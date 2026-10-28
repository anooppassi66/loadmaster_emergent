# Helper: print TEST_ invoices (quotes collection) for Ravi tenant; --clean deletes them
import os, sys, requests
B = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
h = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
q = requests.get(B + "/api/quotes", headers=h)
print("GET /api/quotes", q.status_code)
q = q.json(); q = q if isinstance(q, list) else q.get("items", [])
for x in q:
    if "TEST_" in str(x.get("billToName", "")) or any("TEST_" in str(l.get("name", "")) for l in x.get("lines", []) or []):
        print({k: x.get(k) for k in ["id", "number", "type", "billToName", "billToGstin", "customerId", "status", "total"]}, [(l.get("name"), l.get("hsn"), l.get("qty"), l.get("rate")) for l in x.get("lines", [])])
        if "--clean" in sys.argv:
            print(" deleted", requests.delete(f"{B}/api/quotes/{x['id']}", headers=h).status_code)
