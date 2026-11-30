# Iter 482 edge probes: tombstone resurrection DC, same-id concurrent create gaps, cross-tenant assign-dc, backfill check.
import os, uuid, concurrent.futures as cf, requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
TRIPS, USERS = [], []


def signin(phone, pin):
    d = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


def make_admin(tag):
    sa = signin("9666888937", "1111")
    phone = "95556" + str(uuid.uuid4().int)[:5]
    r = requests.post(f"{API}/users", headers=sa, json={"name": f"TEST_DCEdge{tag}", "phone": phone, "pin": "4822",
        "role": "admin", "createdBy": "s1", "businessName": f"TEST DCE {tag}", "businessType": "both",
        "gmail": f"test_dce_{tag}@example.com", "status": "active"})
    uid = r.json()["id"]; USERS.append(uid)
    requests.post(f"{API}/users/{uid}/subscription", headers=sa, json={"action": "assign", "plan": "six_months", "reason": "TEST"})
    return uid, signin(phone, "4822")


def post(H, uid, tid=None, **kw):
    tid = tid or "TEST_" + uuid.uuid4().hex[:12]
    if tid not in TRIPS:
        TRIPS.append(tid)
    body = {"id": tid, "adminId": uid, "customerId": "TEST_c", "materialId": "TEST_m", "date": "2026-11-10", "status": "new", **kw}
    r = requests.post(f"{API}/trips", headers=H, json=body)
    return r


try:
    A, HA = make_admin("A")
    B, HB = make_admin("B")
    # 1. tombstone resurrection
    t1 = post(HA, A).json(); t2 = post(HA, A).json()
    print("t1,t2", t1["dcNo"], t2["dcNo"])
    print("delete t2", requests.delete(f"{API}/trips/{t2['id']}", headers=HA).status_code)
    import time; time.sleep(1.1)
    from datetime import datetime, timezone, timedelta
    newer = (datetime.now(timezone.utc) + timedelta(seconds=5)).isoformat()
    r = post(HA, A, tid=t2["id"], dcNo=t1["dcNo"], createdAt=newer)
    st = db.trips.find_one({"id": t2["id"]})
    print("RESURRECT status", r.status_code, "resp dc", r.json().get("dcNo"), "stored dc", st.get("dcNo"), "deleted", st.get("deleted"))
    # 2. same-id concurrent creates
    peek0 = requests.get(f"{API}/trips/next-dc", headers=HA).json()["dcNo"]
    sid = "TEST_" + uuid.uuid4().hex[:12]
    with cf.ThreadPoolExecutor(5) as ex:
        res = list(ex.map(lambda _: post(HA, A, tid=sid), range(5)))
    peek1 = requests.get(f"{API}/trips/next-dc", headers=HA).json()["dcNo"]
    print("SAME-ID 5 parallel: codes", [x.status_code for x in res], "dcs", {x.json().get('dcNo') for x in res},
          "stored", db.trips.find_one({"id": sid}).get("dcNo"), "peek before", peek0, "after", peek1)
    # 3. cross-tenant assign-dc
    r = requests.post(f"{API}/trips/{t1['id']}/assign-dc", headers=HB)
    print("CROSS-TENANT assign-dc by B on A trip:", r.status_code, r.text[:100])
    # 4. supervisor-less super admin peek
    sa = signin("9666888937", "1111")
    print("SA next-dc", requests.get(f"{API}/trips/next-dc", headers=sa).status_code, requests.get(f"{API}/trips/next-dc", headers=sa).text)
    print("unauth next-dc", requests.get(f"{API}/trips/next-dc").status_code)
    # 5. PATCH gstTrip flip on trip that has DC
    r = requests.patch(f"{API}/trips/{t1['id']}", headers=HA, json={"gstTrip": True})
    print("flip gst", r.status_code, db.trips.find_one({"id": t1["id"]}).get("dcNo"))
finally:
    db.trips.delete_many({"id": {"$in": TRIPS}})
    for u in USERS:
        for c in ("dc", "payser"):
            db.counters.delete_one({"_id": f"{c}:{u}"})
        db.business_settings.delete_many({"adminId": u}); db.subscription_history.delete_many({"userId": u})
        db.trial_registry.delete_many({"userId": u}); db.sessions.delete_many({"userId": u}); db.users.delete_one({"id": u})
    print("cleanup done", len(TRIPS), "trips", len(USERS), "users")

# 6. backfill check (read-only): Ravi customer 9366898888
cust = list(db.customers.find({"phone": {"$regex": "9366898888"}}, {"_id": 0, "id": 1, "name": 1, "adminId": 1}))
print("customers", cust)
for c in cust:
    ts = list(db.trips.find({"customerId": c["id"], "deleted": {"$ne": True}}, {"_id": 0, "dcNo": 1, "status": 1, "createdAt": 1}).sort("createdAt", 1))
    print(c["name"], [(t.get("dcNo"), t.get("status")) for t in ts])
# duplicate scan per tenant (live+deleted)
pipe = [{"$match": {"dcNo": {"$nin": [None, ""]}, "adminId": {"$nin": [None, ""]}}},
        {"$group": {"_id": {"a": "$adminId", "d": "$dcNo"}, "n": {"$sum": 1}}}, {"$match": {"n": {"$gt": 1}}}]
print("DUP DCs", [(d["_id"]["a"][:8], d["_id"]["d"], d["n"]) for d in db.trips.aggregate(pipe)])
