# Helper: find Ravi's customers having draft/new/loading trips (for PendingDraftBanner tests)
import os, requests, collections
BASE = os.environ["EXPO_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
print(r.status_code, list(r.json().keys()))
tok = r.json().get("token") or r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
S = requests.get(f"{BASE}/api/sync", headers=H).json(); print(list(S.keys())); trips = S.get("trips", [])
if isinstance(trips, dict):
    trips = trips.get("trips") or trips.get("items") or []
print("trips", len(trips))
custs = S.get("customers", [])
cname = {c["id"]: c["name"] for c in custs} if isinstance(custs, list) else {}
by = collections.defaultdict(list)
for t in trips:
    if t.get("status") in ("draft", "new", "loading"):
        by[t.get("customerId")].append((t["id"], t.get("status"), t.get("dcNo"), t.get("materialName")))
for k, v in by.items():
    print(k, cname.get(k), v)
print("customers without pending:", [ (c["id"], c["name"]) for c in custs if c["id"] not in by][:5])
