# Helper: Ravi admin — list drivers + Trip Advance / Trip Advance Return rows for Sand (iteration 449 trip-advance polish tests)
import os, sys, json, requests
BASE = os.environ.get("EXPO_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0]
BASE = BASE.rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
print("login", r.status_code)
tok = r.json().get("token") or r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
ds = requests.get(f"{BASE}/api/drivers", headers=H).json()
if isinstance(ds, dict): ds = ds.get("drivers") or ds.get("items") or []
for d in ds:
    print("DRIVER", d.get("id"), d.get("name"), d.get("status"))
ex = requests.get(f"{BASE}/api/expenses", headers=H).json()
if isinstance(ex, dict): ex = ex.get("expenses") or ex.get("items") or []
adv = requests.get(f"{BASE}/api/advances", headers=H)
print("advances endpoint", adv.status_code)
sand = [d for d in ds if (d.get("name") or "").startswith("Sand")]
sid = sand[0]["id"] if sand else None
print("SAND", sid)
for e in ex:
    if e.get("driverId") == sid and ("Advance" in (e.get("category") or "") or "TEST" in (e.get("note") or "")):
        print("EXP", e.get("id"), e.get("date"), e.get("category"), e.get("amount"), e.get("advanceDate"), e.get("note"))
if len(sys.argv) > 1 and sys.argv[1] == "delete":
    for i in sys.argv[2:]:
        rr = requests.delete(f"{BASE}/api/expenses/{i}", headers=H)
        print("DEL", i, rr.status_code)
