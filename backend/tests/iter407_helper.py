"""Iter 407 helper: mksup (TEST_ supplier + purchase + payment via API) / del (cleanup by id) — used for Supplier Statement preview UI test."""
import os, sys, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
SID = "TEST_sup_ui407"
PID = "TEST_sp_ui407"
PAY = "TEST_pay_ui407"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
cmd = sys.argv[1]
if cmd == "mksup":
    r = s.post(f"{API}/customers", json={"id": SID, "adminId": d["id"], "name": "TEST_Supplier407", "phone": "9000040701",
                                         "partyType": "supplier", "customerType": "non_gst", "openingBalance": 0})
    print("sup", r.status_code)
    r = s.post(f"{API}/supplier_purchases", json={"id": PID, "adminId": d["id"], "supplierId": SID, "amount": 12000,
                                                   "date": "2026-01-10T10:00:00.000Z", "note": "TEST_ stmt row"})
    print("purchase", r.status_code)
    r = s.post(f"{API}/payments", json={"id": PAY, "adminId": d["id"], "customerId": SID, "amount": 5000, "method": "cash",
                                        "date": "2026-01-12T10:00:00.000Z", "note": "TEST_ pay", "direction": "out", "partyType": "supplier"})
    print("payment", r.status_code, r.text[:200])
elif cmd == "del":
    print("del sp", s.delete(f"{API}/supplier_purchases/{PID}").status_code)
    print("del pay", s.delete(f"{API}/payments/{PAY}").status_code)
    print("del sup", s.delete(f"{API}/customers/{SID}").status_code)
