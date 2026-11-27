# Iter 444 helper: inspect & delete TEST expense by id
import os, sys, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}
EID = "mwyqasfp-wyy315a"
ex = [e for e in requests.get(f"{API}/expenses", headers=H).json() if e["id"] == EID]
print("expense:", {k: ex[0].get(k) for k in ("id","category","amount","driverId","adminId","note","paymentSource")} if ex else None)
if len(sys.argv) > 1 and sys.argv[1] == "delete":
    print("delete", requests.delete(f"{API}/expenses/{EID}", headers=H).status_code)
    print("still exists:", any(e["id"] == EID for e in requests.get(f"{API}/expenses", headers=H).json()))
    print("Sand expenses:", len([e for e in requests.get(f"{API}/expenses", headers=H).json() if e.get("driverId") == "mv25g46y-dbcc6lx"]))
