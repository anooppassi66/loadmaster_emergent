# Iter 482: Central per-business DC sequence (every trip gets DC at create; permanent; never reused; per-tenant; concurrency).
import os
import uuid
import concurrent.futures as cf
import pytest
import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = BASE + "/api"
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]

CREATED_TRIPS = []
CREATED_USERS = []


def signin(phone, pin):
    d = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    tok = d.get("token") or d.get("sessionToken")
    assert tok, d
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def make_admin(tag):
    sa = signin("9666888937", "1111")
    phone = "95555" + str(uuid.uuid4().int)[:5]
    r = requests.post(f"{API}/users", headers=sa, json={
        "name": f"TEST_DCAdmin{tag}", "phone": phone, "pin": "4821", "role": "admin", "createdBy": "s1",
        "businessName": f"TEST DC Biz {tag}", "businessType": "both", "gmail": f"test_dc_{tag}@example.com",
        "status": "active"})
    assert r.status_code in (200, 201), r.text
    uid = r.json()["id"]
    CREATED_USERS.append(uid)
    requests.post(f"{API}/users/{uid}/subscription", headers=sa,
                  json={"action": "assign", "plan": "six_months", "reason": "TEST"})
    H = signin(phone, "4821")
    H["_uid"] = uid
    return uid, H


@pytest.fixture(scope="module")
def tenants():
    a = make_admin("A")
    b = make_admin("B")
    yield {"A": a, "B": b}
    ids = [t for t in CREATED_TRIPS]
    db.trips.delete_many({"id": {"$in": ids}})
    for uid in CREATED_USERS:
        db.counters.delete_one({"_id": f"dc:{uid}"})
        db.counters.delete_one({"_id": f"payser:{uid}"})
        db.business_settings.delete_many({"adminId": uid})
        db.subscription_history.delete_many({"userId": uid})
        db.trial_registry.delete_many({"userId": uid})
        db.sessions.delete_many({"userId": uid})
        db.users.delete_one({"id": uid})


def create_trip(H, **kw):
    # Client (store.ts) always stamps adminId = tenant scope
    body = {"adminId": H.get("_uid"),"id": "TEST_" + uuid.uuid4().hex[:12], "customerId": "TEST_cust_dc", "materialId": "TEST_mat_dc", "date": "2026-11-10",
            "status": "new", **kw}
    hdr = {k: v for k, v in H.items() if not k.startswith("_")}
    r = requests.post(f"{API}/trips", headers=hdr, json=body)
    assert r.status_code in (200, 201), r.text
    CREATED_TRIPS.append(body["id"])
    return r.json()


def get_trip(tid):
    return db.trips.find_one({"id": tid}, {"_id": 0})


class TestCentralDc:
    def test_create_all_statuses_sequential(self, tenants):
        uid, H = tenants["A"]
        peek = requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"]
        assert peek == "1"
        dcs = []
        for st in ["new", "draft", "loading", "published", "completed"]:
            t = create_trip(H, status=st)
            dcs.append(t["dcNo"])
            assert get_trip(t["id"])["dcNo"] == t["dcNo"]
            assert get_trip(t["id"])["adminId"] == uid
        assert dcs == ["1", "2", "3", "4", "5"], dcs

    def test_client_dc_ignored(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H, dcNo="999")
        assert t["dcNo"] == "6"

    def test_peek_matches_next_create(self, tenants):
        _, H = tenants["A"]
        peek = requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"]
        peek2 = requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"]
        assert peek == peek2  # read-only
        t = create_trip(H)
        assert t["dcNo"] == peek == "7"

    def test_gst_trip_no_dc(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H, gstTrip=True)
        assert (t.get("dcNo") or "") == ""
        assert (get_trip(t["id"]).get("dcNo") or "") == ""
        r = requests.post(f"{API}/trips/{t['id']}/assign-dc", headers=H)
        assert r.status_code == 200 and r.json()["dcNo"] == ""
        # GST trip didn't consume a number
        assert requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"] == "8"

    def test_patch_cannot_change_dc(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H)
        r = requests.patch(f"{API}/trips/{t['id']}", headers=H, json={"dcNo": "1", "siteLandmark": "TEST_x"})
        assert r.status_code == 200, r.text
        stored = get_trip(t["id"])
        assert stored["dcNo"] == t["dcNo"] and stored["siteLandmark"] == "TEST_x"
        r = requests.patch(f"{API}/trips/{t['id']}", headers=H, json={"dcNo": "", "status": "completed"})
        assert r.status_code == 200
        assert get_trip(t["id"])["dcNo"] == t["dcNo"]

    def test_dcless_trip_gets_dc_on_update(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H)
        db.trips.update_one({"id": t["id"]}, {"$set": {"dcNo": ""}})  # simulate legacy
        peek = requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"]
        r = requests.patch(f"{API}/trips/{t['id']}", headers=H, json={"siteLandmark": "TEST_y"})
        assert r.status_code == 200
        assert get_trip(t["id"])["dcNo"] == peek

    def test_assign_dc_idempotent(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H, status="new")
        for _ in range(2):
            r = requests.post(f"{API}/trips/{t['id']}/assign-dc", headers=H)
            assert r.status_code == 200, r.text
            assert r.json()["dcNo"] == t["dcNo"]
        db.trips.update_one({"id": t["id"]}, {"$set": {"dcNo": ""}})
        peek = requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"]
        r = requests.post(f"{API}/trips/{t['id']}/assign-dc", headers=H)
        assert r.status_code == 200 and r.json()["dcNo"] == peek
        assert requests.post(f"{API}/trips/TEST_nope_x/assign-dc", headers=H).status_code == 404

    def test_deleted_dc_not_reused(self, tenants):
        _, H = tenants["A"]
        t = create_trip(H)
        r = requests.delete(f"{API}/trips/{t['id']}", headers=H)
        assert r.status_code in (200, 204), r.text
        nxt = create_trip(H)
        assert int(nxt["dcNo"]) == int(t["dcNo"]) + 1

    def test_tenants_independent(self, tenants):
        _, HB = tenants["B"]
        assert requests.get(f"{API}/trips/next-dc", headers=HB).json()["dcNo"] == "1"
        t = create_trip(HB)
        assert t["dcNo"] == "1"
        t2 = create_trip(HB, status="draft")
        assert t2["dcNo"] == "2"

    def test_concurrent_creates_unique(self, tenants):
        _, H = tenants["A"]
        start = int(requests.get(f"{API}/trips/next-dc", headers=H).json()["dcNo"])
        with cf.ThreadPoolExecutor(10) as ex:
            res = list(ex.map(lambda _: create_trip(H), range(10)))
        dcs = sorted(int(r["dcNo"]) for r in res)
        assert dcs == list(range(start, start + 10)), dcs

    def test_no_duplicates_in_tenant(self, tenants):
        uid, _ = tenants["A"]
        dcs = [t["dcNo"] for t in db.trips.find({"adminId": uid, "dcNo": {"$nin": ["", None]}})]
        assert len(dcs) == len(set(dcs))
