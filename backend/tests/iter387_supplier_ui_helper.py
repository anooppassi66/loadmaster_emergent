"""Iter 387 helper: create / delete ONE TEST_ supplier party for Ravi (UI exclusion check)."""
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
SID = "TEST_sup_ui387"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
if sys.argv[1] == "create":
    r = s.post(f"{API}/customers", json={"id": SID, "adminId": d["id"], "name": "TEST_SupplierUI", "phone": "9000012345",
                                         "partyType": "supplier", "customerType": "non_gst", "openingBalance": 12345})
    print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "name", "partyType", "openingBalance")}))
else:
    r = s.delete(f"{API}/customers/{SID}")
    print(r.status_code, r.text[:200])
