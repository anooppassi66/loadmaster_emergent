# Iter 374 helper (Ravi tenant): list TEST_ materials, delete material by id, set/clear Twins materialRates.
import os, sys, requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}
TWINS = "mvlxy911-bn785vg"
cmd = sys.argv[1]
if cmd == "mats":
    for m in requests.get(f"{API}/materials", headers=H).json():
        print("MAT", m["id"], m["name"], m.get("purchaseRate"), m.get("saleRate"))
elif cmd == "matdel":  # matdel <id>
    r = requests.delete(f"{API}/materials/{sys.argv[2]}", headers=H)
    print(r.status_code, r.text[:200])
elif cmd == "twins":  # twins clear | twins show
    if sys.argv[2] == "clear":
        r = requests.patch(f"{API}/customers/{TWINS}", headers=H, json={"materialRates": {}})
        print(r.status_code, r.json().get("materialRates"))
    else:
        for c in requests.get(f"{API}/customers", headers=H).json():
            if c["id"] == TWINS:
                print("TWINS rates", c.get("materialRates"))
elif cmd == "trips":
    print("trip count", len(requests.get(f"{API}/trips", headers=H).json()))
