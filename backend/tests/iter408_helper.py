"""Iter 408 helper: mkcust (TEST_ customer with opening + advance + payment) / del (cleanup by id) — used for Customer metrics (Opening/Sales/Received) UI test."""
import os, sys, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
CID = "TEST_cust_ui408"
PAY = "TEST_pay_ui408"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
cmd = sys.argv[1]
if cmd == "mkcust":
    r = s.post(f"{API}/customers", json={"id": CID, "adminId": d["id"], "name": "TEST_Cust408", "phone": "9000040801",
                                         "customerType": "non_gst", "openingBalance": 10000, "advancePayment": 3000})
    print("cust", r.status_code, r.text[:200])
    r = s.post(f"{API}/payments", json={"id": PAY, "adminId": d["id"], "customerId": CID, "amount": 1500, "method": "cash",
                                        "date": "2026-01-12T10:00:00.000Z", "note": "TEST_ pay"})
    print("payment", r.status_code, r.text[:200])
elif cmd == "del":
    print("del pay", s.delete(f"{API}/payments/{PAY}").status_code)
    print("del cust", s.delete(f"{API}/customers/{CID}").status_code)
