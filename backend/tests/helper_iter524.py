"""Iteration 524 helper: create / inspect / clean the TEST supplier used in UI tests (Task admin)."""
import os, sys, json, requests
API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
SID = "TEST_sup_iter524_ui"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
admin = d.get("adminId") or d["id"]
cmd = sys.argv[1]
if cmd == "create":
    r = s.post(f"{API}/customers", json={"id": SID, "adminId": admin, "name": "TEST Supplier iter524",
                                         "phone": "9000052499", "partyType": "supplier", "openingBalance": 0})
    print(r.status_code, r.text[:200])
elif cmd == "show":
    sp = [x for x in s.get(f"{API}/supplier_purchases").json() if x.get("supplierId") == SID]
    pays = [x for x in s.get(f"{API}/payments").json() if x.get("customerId") == SID]
    trips = [x for x in s.get(f"{API}/trips").json() if x.get("purchaseSupplierId") == SID or "TEST" in str(x.get("customerName", "")) + str(x.get("notes", ""))]
    print("PURCHASES", json.dumps([{k: x.get(k) for k in ("id", "amount", "date", "deleted")} for x in sp]))
    print("PAYMENTS", json.dumps([{k: x.get(k) for k in ("id", "amount", "method", "supplierPurchaseId", "deleted")} for x in pays]))
    print("TRIPS", json.dumps([{k: x.get(k) for k in ("id", "customerName", "customerId", "status", "purchaseQuantity", "purchaseRate", "purchasePaidAmount", "purchasePaidMode", "purchaseSupplierId", "paymentSource", "rate", "quantity", "deleted")} for x in trips]))
elif cmd == "clean":
    for x in s.get(f"{API}/payments").json():
        if x.get("customerId") == SID:
            print("del pay", x["id"], s.delete(f"{API}/payments/{x['id']}").status_code)
    for x in s.get(f"{API}/supplier_purchases").json():
        if x.get("supplierId") == SID:
            print("del sp", x["id"], s.delete(f"{API}/supplier_purchases/{x['id']}").status_code)
    for tid in sys.argv[2:]:
        print("del trip", tid, s.delete(f"{API}/trips/{tid}").status_code)
    print("del sup", s.delete(f"{API}/customers/{SID}").status_code)
elif cmd == "lp_create":
    r = s.post(f"{API}/loading_points", json={"id": "TEST_lp_iter524", "adminId": admin, "name": "TEST LP iter524", "supplierId": SID})
    print(r.status_code, r.text[:200])
elif cmd == "lp_delete":
    print("del lp", s.delete(f"{API}/loading_points/TEST_lp_iter524").status_code)
