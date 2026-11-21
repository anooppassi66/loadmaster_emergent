# Iter 373 helper: set/clear Twins materialRates, create/delete TEST_ supervisor, inspect material (Ravi tenant).
import os, sys, json, requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}
RAVI_ID = (d.get("user") or {}).get("id")
TWINS = "mvlxy911-bn785vg"
cmd = sys.argv[1]
if cmd == "twins":  # twins <matId> <rate> | twins clear
    rates = {} if sys.argv[2] == "clear" else {sys.argv[2]: float(sys.argv[3])}
    r = requests.patch(f"{API}/customers/{TWINS}", headers=H, json={"materialRates": rates})
    print(r.status_code, r.json().get("materialRates"))
elif cmd == "mat":
    for m in requests.get(f"{API}/materials", headers=H).json():
        if m["name"].startswith("TEST_"):
            print("MAT", m["id"], m["name"], m.get("purchaseRate"), m.get("saleRate"), m.get("description"))
elif cmd == "supadd":
    r = requests.post(f"{API}/users", headers=H, json={"name": "TEST_Sup373", "phone": "9000373373", "pin": "3737",
                      "role": "supervisor", "createdBy": RAVI_ID, "status": "active",
                      "permissions": {"canAccessMaterials": True}})
    print(r.status_code, {k: v for k, v in r.json().items() if k in ("id", "name", "role", "adminId", "createdBy", "permissions", "detail")})
elif cmd == "supdel":
    r = requests.delete(f"{API}/users/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
elif cmd == "users":
    for u in requests.get(f"{API}/users", headers=H).json():
        if (u.get("name") or "").startswith("TEST_"):
            print(u["id"], u["name"], u["role"], u.get("phone"))
