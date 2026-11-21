# Helper: list/delete Ravi's TEST trips (Add Trip UI polish regression, iteration 366)
import os, sys, json, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
token = tok.get("token") or tok.get("sessionToken") or (tok.get("session") or {}).get("token")
H = {"Authorization": f"Bearer {token}"}
cmd = sys.argv[1]
if cmd == "list":
    trips = [t for t in requests.get(f"{BASE}/api/sync", headers=H).json().get("trips", []) if not t.get("deleted")]
    trips = sorted(trips, key=lambda t: t.get("createdAt") or "", reverse=True)[:int(sys.argv[2]) if len(sys.argv) > 2 else 3]
    for t in trips:
        print(json.dumps({k: t.get(k) for k in ["id","dcNo","status","customerId","materialId","driverId","vehicleId","siteLandmark","quantity","rate","amount","purchaseQuantity","purchaseRate","purchaseAmount","createdAt","createdByUserId"]}))
elif cmd == "delete":
    r = requests.delete(f"{BASE}/api/trips/{sys.argv[2]}", headers=H); print(r.status_code, r.text[:200])
elif cmd == "notifs":
    r = requests.get(f"{BASE}/api/sync", headers=H).json()
    print([k for k in r.keys()])
