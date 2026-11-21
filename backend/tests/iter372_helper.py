# Iter 372 helper: inspect TEST_MAT material + customer materialRates (Ravi tenant). Read-only unless "clear".
import os, sys, json, requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}
mats = requests.get(f"{API}/materials", headers=H).json()
for m in mats:
    print("MAT", m["id"], m["name"], m.get("purchaseRate"), m.get("saleRate"), m.get("createdAt"))
custs = requests.get(f"{API}/customers", headers=H).json()
for c in custs:
    print("CUST", c["id"], c["name"], c.get("materialRates"))
if len(sys.argv) > 1 and sys.argv[1] == "trips":
    trips = requests.get(f"{API}/trips", headers=H).json()
    for t in sorted(trips, key=lambda x: x.get("createdAt", ""))[-5:]:
        print("TRIP", t["id"], t.get("customerId"), t.get("materialId"), t.get("rate"), t.get("purchaseRate"), t.get("status"), t.get("createdAt"))
