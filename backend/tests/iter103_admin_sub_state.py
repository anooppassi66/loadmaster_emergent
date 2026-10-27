# Helper: print admins' subscription state (iteration 103 - admin subscription details page)
import os, sys, json, requests
from datetime import datetime, timezone

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
print(r.status_code, list(r.json().keys()))
tok = r.json().get("token") or r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
us = requests.get(f"{BASE}/api/users", headers=H).json()
us = us if isinstance(us, list) else us.get("items", us)
now = datetime.now(timezone.utc)
for u in us:
    if u.get("role") != "admin":
        continue
    sub = u.get("subscription") or {}
    print(u["id"], u.get("name"), u.get("status"), u.get("disabled"), u.get("subscriptionPlan"), u.get("subscriptionStartAt"), u.get("subscriptionExpiresAt"))
