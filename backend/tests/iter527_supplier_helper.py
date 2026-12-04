# Iter 527 helper: create/patch/inspect/cleanup TEST supplier + trips for Trip supplier status display tests.
import json, os, sys, requests
API = "http://localhost:8001/api"
STATE = "/tmp/iter527_state.json"


def sess():
    s = requests.Session()
    r = s.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    s.headers["Authorization"] = f"Bearer {tok}"
    u = d.get("user", d)
    s.admin_id = u.get("adminId") or u.get("id")
    return s


def load():
    return json.load(open(STATE)) if os.path.exists(STATE) else {"sup": [], "trip": []}


def save(st):
    json.dump(st, open(STATE, "w"))


cmd = sys.argv[1]
s = sess()
st = load()
if cmd == "mksup":
    sid = "TEST_sup527_a1"
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": s.admin_id, "name": "TEST Sup iter527",
                                         "phone": "9000052700", "partyType": "supplier", "openingBalance": 0})
    print(r.status_code, r.text[:200])
    st["sup"].append(sid); save(st)
elif cmd == "find":
    d = s.get(f"{API}/sync").json()
    trips = d.get("trips") or d.get("data", {}).get("trips") or []
    for t in trips:
        if t.get("purchaseSupplierId", "") and str(t.get("purchaseSupplierId")).startswith("TEST_sup527") or "iter527" in json.dumps(t):
            print({k: t.get(k) for k in ["id", "dcNo", "status", "customerName", "purchaseQuantity", "purchaseRate",
                                         "purchaseSupplierId", "purchasePaidAmount", "purchasePaidMode", "paymentSource", "loadingPointId", "deleted"]})
elif cmd == "addtrip":
    st["trip"].append(sys.argv[2]); save(st)
elif cmd == "patch":
    r = s.patch(f"{API}/trips/{sys.argv[2]}", json=json.loads(sys.argv[3]))
    print(r.status_code, r.text[:150])
elif cmd == "cleanup":
    for t in st["trip"]:
        print("del trip", t, s.delete(f"{API}/trips/{t}").status_code)
    for c in st["sup"]:
        print("del sup", c, s.delete(f"{API}/customers/{c}").status_code)
elif cmd == "keys":
    d = s.get(f"{API}/sync").json()
    print(list(d.keys())[:40])
if cmd == "mkovtrips":
    import datetime
    now = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")
    base = {"adminId": s.admin_id, "date": now, "createdAt": now, "status": "new",
            "customerId": "mx7qd2s5-kulspee", "customerName": "TEST_Cust527", "materialId": "mwqslrwd-g7s93pi", "materialName": "Robo Sand",
            "quantity": 10, "rate": 300, "amount": 3000, "siteLandmark": "Miyapur"}
    a = dict(base, id="TEST_trip527_sup", purchaseQuantity=10, purchaseRate=200, purchaseSupplierId="TEST_sup527_a1",
             purchasePaidAmount=1000, purchasePaidMode="PhonePe", purchasePaidAt=now, paymentSource="admin_paid")
    b = dict(base, id="TEST_trip527_nosup", purchaseQuantity=10, purchaseRate=200, paymentSource="admin_paid")
    for t in (a, b):
        r = s.post(f"{API}/trips", json=t); print(t["id"], r.status_code, r.text[:120])
        st["trip"].append(t["id"])
    save(st)
elif cmd == "lps":
    d = s.get(f"{API}/sync").json()
    for l in d.get("loading_points", []):
        print(l.get("id"), l.get("name"), l.get("supplierId"), l.get("adminId"))
if cmd == "mkadv":
    import datetime
    now = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000Z")
    t = {"id": "TEST_trip527_adv", "adminId": s.admin_id, "date": now, "createdAt": now, "status": "new",
         "customerId": "mx7qd2s5-kulspee", "customerName": "TEST_Cust527adv", "materialId": "mwqslrwd-g7s93pi", "materialName": "Robo Sand",
         "quantity": 10, "rate": 300, "amount": 3000, "siteLandmark": "Miyapur", "purchaseQuantity": 10, "purchaseRate": 200,
         "purchaseSupplierId": "TEST_sup527_a1", "paymentSource": "advance"}
    r = s.post(f"{API}/trips", json=t); print(r.status_code, r.text[:80])
    st["trip"].append(t["id"]); save(st)
