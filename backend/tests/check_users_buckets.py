# Helper: replicate frontend subBucket logic on live data to cross-check chip counts
import os, requests, datetime
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
print(r.status_code, list(r.json().keys()))
tok = r.json().get("token") or r.json().get("sessionToken")
h = {"Authorization": f"Bearer {tok}"}
u = requests.get(f"{BASE}/api/users", headers=h)
users = u.json()
if isinstance(users, dict):
    users = users.get("users") or users.get("items") or []
print("total", len(users))
now = datetime.datetime.now(datetime.timezone.utc)
for x in users:
    if x.get("role") != "admin":
        continue
    exp = x.get("subscriptionExpiresAt")
    expired = None
    if exp:
        try:
            expired = datetime.datetime.fromisoformat(exp.replace("Z", "+00:00")) <= now
        except Exception:
            expired = "bad"
    print(x.get("name"), "|", x.get("businessName"), "|", x.get("phone"), "| status", x.get("status"), "| dis", x.get("disabled"),
          "| plan", x.get("subscriptionPlan"), "| days", x.get("subscriptionDays"), "| price", x.get("subscriptionPrice"), "| expired", expired)
