# Creates a TEST_ trip in "new" status for Ravi (to reach the Loading sheet in Trip Overview)
import os, requests, json, copy, time
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()["sessionToken"]
H = {"Authorization": f"Bearer {tok}"}
trips = requests.get(f"{BASE}/api/sync", headers=H).json()["trips"]
tpl = [t for t in trips if t["id"] == "mwqgvmoz-0hni9y2"][0]
new = copy.deepcopy(tpl)
for k in ["id", "deleted", "deletedAt", "_id", "updatedAt"]:
    new.pop(k, None)
new["id"] = "test366-" + str(int(time.time()))
new["siteLandmark"] = "TEST_Loading Sheet 366"
new["createdAt"] = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
r = requests.post(f"{BASE}/api/trips", headers=H, json=new)
print(r.status_code, r.text[:300])
