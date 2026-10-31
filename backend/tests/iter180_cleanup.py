# Iteration 180 cleanup: remove TEST_ customers created in Task tenant + their invoices
import os, requests
B = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
h = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cs = [c for c in requests.get(B + "/api/customers", headers=h).json() if (c.get("name") or "").startswith("TEST_")]
ids = {c["id"] for c in cs}
for q in requests.get(B + "/api/quotes", headers=h).json():
    if q.get("customerId") in ids or (q.get("billToName") or "").startswith("TEST_"):
        print("del quote", q["id"], q.get("number"), requests.delete(f"{B}/api/quotes/{q['id']}", headers=h).status_code)
for c in cs:
    print("del customer", c["id"], c["name"], requests.delete(f"{B}/api/customers/{c['id']}", headers=h).status_code)
