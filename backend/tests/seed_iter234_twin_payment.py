import os, json, requests
from datetime import date
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session(); s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}"})
ids = json.load(open("/tmp/inv231_ids.json"))
print(s.post(f"{BASE}/api/payments", json={"customerId": ids["twinCust"], "date": date.today().isoformat(), "amount": 500, "invoiceId": ids["twin"], "note": "TEST_231 linked", "adminId": A}).status_code)
