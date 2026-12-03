# Fixture helper for PendingDraftBanner UI test: create / delete a TEST_ draft trip for a customer
import os, sys, json, requests
BASE = os.environ["EXPO_BACKEND_URL"].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()["sessionToken"]
H = {"Authorization": f"Bearer {tok}"}
cmd = sys.argv[1]
if cmd == "create":
    cust = sys.argv[2]
    body = {"id": "TEST_pdb_" + os.urandom(4).hex(), "customerId": cust, "date": "2026-12-01", "dcNo": "098",
            "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "status": "draft", "materialId": requests.get(f"{BASE}/api/materials", headers=H).json()[0]["id"], "materialName": "TEST_mat", "vehicleNumber": "TEST01"}
    r = requests.post(f"{BASE}/api/trips", json=body, headers=H)
    print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "status", "dcNo", "customerId")}) if r.ok else r.text)
elif cmd == "delete":
    r = requests.delete(f"{BASE}/api/trips/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
elif cmd == "list":
    trips = requests.get(f"{BASE}/api/trips", headers=H).json()
    for t in trips:
        if t.get("customerId") == sys.argv[2]:
            print(t["id"], t.get("status"), t.get("dcNo"), t.get("materialName"), t.get("createdAt"))
