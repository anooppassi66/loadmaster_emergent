# Helper: print/cleanup TEST_ customers in Ravi tenant (customer redesign retest)
import os, sys, requests
B = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
h = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
c = requests.get(B + "/api/customers", headers=h).json()
c = c if isinstance(c, list) else c.get("items", [])
for x in (c if "--clean" not in sys.argv else []):
    if x.get("name", "").startswith("TEST_"):
        print({k: x.get(k) for k in ["id", "name", "customerType", "gstin", "openingBalance", "advanceBalance", "advancePayment", "creditDays"]})
        if "--clean" in sys.argv:
            print(" deleted", requests.delete(f"{B}/api/customers/{x['id']}", headers=h).status_code)

# Trips belonging to TEST_ customers
ids = {x["id"] for x in c if x.get("name", "").startswith("TEST_")}
tr = requests.get(B + "/api/trips", headers=h).json()
tr = tr if isinstance(tr, list) else tr.get("items", [])
for t in tr:
    if t.get("customerId") in ids:
        print("trip", t["id"], t.get("status"), t.get("quantity"), t.get("rate"), t.get("siteLandmark"))
        if "--clean" in sys.argv:
            print(" deleted trip", requests.delete(f"{B}/api/trips/{t['id']}", headers=h).status_code)
if "--clean" in sys.argv:
    for x in c:
        if x.get("name", "").startswith("TEST_"):
            print(" deleted customer", x["id"], requests.delete(f"{B}/api/customers/{x['id']}", headers=h).status_code)
