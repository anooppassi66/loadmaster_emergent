"""Iteration 525 helper: inspect / clean the TEST supplier 'TEST Sup iter525' (Task admin) used in UI tests."""
import os, sys, json, requests
API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
NAME = "TEST Sup iter525"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
admin = d.get("adminId") or d["id"]
cmd = sys.argv[1]
sups = [c for c in s.get(f"{API}/customers").json() if c.get("name") == NAME and not c.get("deleted")]
SID = sups[0]["id"] if sups else None
print("SID", SID)
if cmd == "show":
    sp = [x for x in s.get(f"{API}/supplier_purchases").json() if x.get("supplierId") == SID]
    pays = [x for x in s.get(f"{API}/payments").json() if x.get("customerId") == SID]
    trips = [x for x in s.get(f"{API}/trips").json() if SID and x.get("purchaseSupplierId") == SID]
    print("PURCHASES", json.dumps([{k: x.get(k) for k in ("id", "amount", "qty", "rate", "note", "materialId", "materialName", "deleted")} for x in sp]))
    print("PAYMENTS", json.dumps([{k: x.get(k) for k in ("id", "amount", "method", "deleted")} for x in pays]))
    print("TRIPS", json.dumps([{k: x.get(k) for k in ("id", "dcNo", "materialName", "loadingPointId", "loadingPointName", "vehicleNumber", "purchaseQuantity", "purchaseRate", "deleted")} for x in trips]))
    mats = s.get(f"{API}/materials").json()
    print("MATERIALS", [(m["id"], m["name"]) for m in mats][:10])
elif cmd == "clean":
    for x in s.get(f"{API}/payments").json():
        if SID and x.get("customerId") == SID:
            print("del pay", x["id"], s.delete(f"{API}/payments/{x['id']}").status_code)
    for x in s.get(f"{API}/supplier_purchases").json():
        if SID and x.get("supplierId") == SID:
            print("del sp", x["id"], s.delete(f"{API}/supplier_purchases/{x['id']}").status_code)
    for tid in sys.argv[2:]:
        print("del trip", tid, s.delete(f"{API}/trips/{tid}").status_code)
    if SID:
        print("del sup", s.delete(f"{API}/customers/{SID}").status_code)
