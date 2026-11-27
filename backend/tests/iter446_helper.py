# Iter 446 helper: list / delete TEST_iter446 expenses (by id) for Ravi; Driver Advances redesign check
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
print("signin", r.status_code, list(r.json().keys())[:10])
j = r.json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
SAND = "mv25g46y-dbcc6lx"
resp = requests.get(f"{API}/expenses", headers=H)
ex = resp.json()
if isinstance(ex, dict):
    print("expenses keys", list(ex.keys()))
    ex = ex.get("items") or ex.get("expenses") or []
mine = [e for e in ex if "TEST_iter446" in (e.get("note") or "")]
for e in mine:
    print({k: e.get(k) for k in ("id", "category", "amount", "driverId", "note", "date", "paymentSource")})
sand = [e for e in ex if e.get("driverId") == SAND]
print("total expenses:", len(ex), "Sand expenses:", len(sand))
for e in sand:
    print("  ", {k: e.get(k) for k in ("id", "category", "amount", "date", "paymentSource", "note")})
if len(sys.argv) > 2 and sys.argv[1] == "delete":
    for eid in sys.argv[2:]:
        print("delete", eid, requests.delete(f"{API}/expenses/{eid}", headers=H).status_code)
    ex2 = requests.get(f"{API}/expenses", headers=H).json()
    if isinstance(ex2, dict):
        ex2 = ex2.get("items") or ex2.get("expenses") or []
    print("remaining ids:", [e["id"] for e in ex2 if e["id"] in sys.argv[2:]])
