# Setup/cleanup helper for Drivers tab UI test: creates TEST_ supervisor under Ravi, prints attendance today
import os, sys, json, requests, datetime
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
tok = r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
cmd = sys.argv[1]
if cmd == "create":
    body = {"name": "TEST_Sup Drivers", "phone": "9000077771", "pin": "4321", "role": "supervisor", "status": "active"}
    rr = requests.post(f"{BASE}/api/users", json=body, headers=H)
    print(rr.status_code, rr.text[:300])
elif cmd == "delete":
    rr = requests.delete(f"{BASE}/api/users/{sys.argv[2]}", headers=H)
    print(rr.status_code, rr.text[:200])
elif cmd == "att":
    rr = requests.get(f"{BASE}/api/attendance", headers=H)
    print(rr.status_code)
    data = rr.json() if rr.ok else []
    today = datetime.date.today().isoformat()
    t = [a for a in data if a.get("date") == today]
    print(today, len(t), json.dumps([(a.get("driverId"), a.get("status")) for a in t]))
    rd = requests.get(f"{BASE}/api/drivers", headers=H)
    print("drivers", rd.status_code, json.dumps([(d.get("id"), d.get("name"), d.get("disabled")) for d in rd.json()]) if rd.ok else rd.text[:200])
elif cmd == "grant":
    rr = requests.patch(f"{BASE}/api/users/{sys.argv[2]}", json={"permissions": {"canAccessDrivers": True, "canMarkAttendance": True}}, headers=H)
    print(rr.status_code, json.dumps(rr.json().get("permissions")) if rr.ok else rr.text[:300])
