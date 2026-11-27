# Iter 445 helper: list / delete TEST_iter445 expenses (by id) for Ravi
import os, sys, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}
SAND = "mv25g46y-dbcc6lx"
ex = requests.get(f"{API}/expenses", headers=H).json()
mine = [e for e in ex if "TEST_iter445" in (e.get("note") or "")]
for e in mine:
    print({k: e.get(k) for k in ("id", "category", "amount", "driverId", "note", "date", "createdAt")})
print("Sand expenses:", len([e for e in ex if e.get("driverId") == SAND]))
if len(sys.argv) > 2 and sys.argv[1] == "delete":
    for eid in sys.argv[2:]:
        print("delete", eid, requests.delete(f"{API}/expenses/{eid}", headers=H).status_code)
    ex = requests.get(f"{API}/expenses", headers=H).json()
    print("remaining ids:", [e["id"] for e in ex if e["id"] in sys.argv[2:]])
    print("Sand expenses:", len([e for e in ex if e.get("driverId") == SAND]))
