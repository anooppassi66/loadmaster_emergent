# Iter 375 helper: supervisor TEST_Sup375 info, TEST_ customer listing/deletion, supervisor deletion (via Ravi).
import os, sys, json, requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"


def login(phone, pin):
    d = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return d, {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


cmd = sys.argv[1]
if cmd == "sup":
    d, H = login("9000037501", "1234")
    u = d.get("user") or {}
    print("keys", list(d.keys()))
    print("user", json.dumps({k: u.get(k) for k in ("id", "name", "role", "adminId", "active", "permissions")}))
    for ep in ("materials", "customers", "admins"):
        r = requests.get(f"{API}/{ep}", headers=H)
        print(ep, r.status_code, (r.text[:150] if r.status_code != 200 else f"count={len(r.json())}"))
elif cmd == "custs":
    d, H = login("9666505054", "2288")
    for c in requests.get(f"{API}/customers", headers=H).json():
        if c["name"].startswith("TEST_"):
            print("CUST", c["id"], c["name"], c.get("materialRates"), c.get("createdBy"))
    print("total", len(requests.get(f"{API}/customers", headers=H).json()))
elif cmd == "custdel":
    d, H = login("9666505054", "2288")
    r = requests.delete(f"{API}/customers/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
elif cmd == "userdel":
    d, H = login("9666505054", "2288")
    r = requests.delete(f"{API}/users/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
    r = requests.get(f"{API}/users", headers=H)
    print("still present:", any(u.get("id") == sys.argv[2] for u in r.json()) if r.status_code == 200 else r.status_code)
