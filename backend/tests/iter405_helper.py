"""Iter 405 helper. Usage: python iter405_helper.py mksup | show | delsup <id> | delbill <id>... | delsp <id>..."""
import os
import sys
import uuid
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
cmd = sys.argv[1]
if cmd == "mksup":
    sid = "TEST_sup_" + uuid.uuid4().hex[:8]
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": d["id"], "name": "TEST_SupplierUI405",
                                         "phone": "9000040501", "partyType": "supplier", "openingBalance": 1000,
                                         "gstin": "36AAAAA0000A1Z5"})
    print(r.status_code, sid)
elif cmd == "show":
    for b in s.get(f"{API}/purchase_bills").json():
        if "TEST_" in str(b.get("sellerName", "")) or str(b.get("id")).startswith("TEST_"):
            print("bill", {k: b.get(k) for k in ("id", "sellerName", "supplierId", "invoiceNo", "gstPercent", "reminderDate", "totalAmount", "returnStatus")})
    for p in s.get(f"{API}/supplier_purchases").json():
        if str(p.get("supplierId", "")).startswith("TEST_") or "TEST_" in str(p.get("note")):
            print("sp", p)
    for p in s.get(f"{API}/payments").json():
        if str(p.get("customerId", "")).startswith("TEST_"):
            print("pay", {k: p.get(k) for k in ("id", "customerId", "amount", "direction", "method")})
    for c in s.get(f"{API}/customers").json():
        if str(c.get("id", "")).startswith("TEST_"):
            print("cust", c.get("id"), c.get("name"))
elif cmd == "delsup":
    for i in sys.argv[2:]:
        print(i, s.delete(f"{API}/customers/{i}").status_code)
elif cmd == "delbill":
    for i in sys.argv[2:]:
        print(i, s.delete(f"{API}/purchase_bills/{i}").status_code)
elif cmd == "delsp":
    for i in sys.argv[2:]:
        print(i, s.delete(f"{API}/supplier_purchases/{i}").status_code)
