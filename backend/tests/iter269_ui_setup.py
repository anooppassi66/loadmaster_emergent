# Iter 269 UI helper: create/delete a TEST_ gstTrip with loading point 'Koti' for admin Task
import os, sys, json, requests

BASE = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
s = requests.Session()
me = s.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers.update({"Authorization": f"Bearer {me['sessionToken']}"})
if sys.argv[1] == "create":
    c = [x for x in s.get(f"{BASE}/api/customers").json() if not x.get("deleted")][0]
    m = [x for x in s.get(f"{BASE}/api/materials").json() if not x.get("deleted")][0]
    r = s.post(f"{BASE}/api/trips", json={
        "adminId": me["id"], "customerId": c["id"], "customerName": c.get("name"),
        "materialId": m["id"], "materialName": m.get("name"), "date": "2026-11-05T18:30:00.000Z",
        "siteLandmark": "TEST_Achampet", "gstTrip": True, "status": "published",
        "loadingPointId": "mvzc4ms8-9oqytio", "loadingPointName": "Koti",
        "loadingLat": 17.385, "loadingLng": 78.4867, "deliveryLat": 16.8, "deliveryLng": 78.6,
        "quantity": 1, "rate": 1, "amount": 1,
    })
    print(json.dumps({"id": r.json().get("id"), "lp": r.json().get("loadingPointName"), "dc": r.json().get("dcNo")}))
else:
    print(json.dumps(s.delete(f"{BASE}/api/trips/{sys.argv[2]}").json()))
