# Iter 323 helper: sign in as Ravi and list trips by status (for Loading sheet UI test)
import os, sys, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE}/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
j = r.json()
tok = j.get("token") or j.get("sessionToken")
print("signin", r.status_code, list(j.keys())[:8])
h = {"Authorization": f"Bearer {tok}"}
t = requests.get(f"{API}/trips", headers=h, timeout=30)
trips = t.json()
if isinstance(trips, dict):
    trips = trips.get("trips") or trips.get("items") or []
from collections import Counter
print(Counter(x.get("status") for x in trips))
for x in trips:
    if x.get("status") in ("planned", "loading") or (len(sys.argv) > 1 and x.get("id") == sys.argv[1]):
        print(x.get("id"), x.get("status"), x.get("customerName"), x.get("materialName"), x.get("driverName"), x.get("date"), x.get("isDraft"), x.get("purchaseQuantity"), x.get("purchaseRate"))
