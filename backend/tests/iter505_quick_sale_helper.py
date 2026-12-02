# Iter 505 helper: create/show/delete TEST_ draft trips (no sale) for Trips-tab Quick Sale sheet (Task admin)
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login(os.environ.get("LM_PHONE", "6363636363"), os.environ.get("LM_PIN", "2288"))
cmd = sys.argv[1]
if cmd == "info":
    print({k: au.get(k) for k in ("id", "adminId", "role", "businessType", "name")})
    cs = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")]
    print("customers", [(c["id"], c.get("name"), c.get("customerType")) for c in cs[:6]])
elif cmd == "create":
    cid = sys.argv[2]
    c = next(x for x in requests.get(f"{B}/api/customers", headers=A).json() if x["id"] == cid)
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    vs = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")]
    ds = [x for x in requests.get(f"{B}/api/drivers", headers=A).json() if not x.get("deleted")]
    base = {"adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
            "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
            "quantity": 0, "rate": 0, "amount": 0,
            "purchaseQuantity": 10, "purchaseRate": 500, "status": "draft",
            "loadingPointName": "TEST_LP", "siteLandmark": "TEST_QuickSale"}
    if vs:
        base.update({"vehicleId": vs[0]["id"], "vehicleNumber": vs[0].get("number") or vs[0].get("vehicleNumber")})
    if ds:
        base["driverId"] = ds[0]["id"]
    out = {}
    for k in sys.argv[3:]:
        p = dict(base, siteLandmark=f"TEST_QS_{k}")
        if k.startswith("nopurch"):
            p.update(purchaseQuantity=0, purchaseRate=0)
        t = requests.post(f"{B}/api/trips", headers=A, json=p).json()
        if t.get("status") != "draft":
            requests.patch(f"{B}/api/trips/{t['id']}", headers=A, json={"status": "draft"})
        out[k] = t["id"]
    print(json.dumps(out))
elif cmd == "show":
    r = requests.get(f"{B}/api/trips", headers=A).json()
    for tid in sys.argv[2:]:
        t = next((x for x in r if x["id"] == tid), None)
        print(tid, t and {k: t.get(k) for k in ("status", "quantity", "rate", "amount", "purchaseQuantity",
                                                 "purchaseRate", "billType", "approvedByUserId", "customerId")})
elif cmd == "bal":
    cid = sys.argv[2]
    r = requests.get(f"{B}/api/trips", headers=A).json()
    pub = [x for x in r if x.get("customerId") == cid and x.get("status") not in ("draft", "cancelled") and not x.get("deleted")]
    print("published_trip_sum", round(sum(float(x.get("amount") or 0) for x in pub), 2), "count", len(pub))
elif cmd == "delete":
    for tid in sys.argv[2:]:
        print(tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
