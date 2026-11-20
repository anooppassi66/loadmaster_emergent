# Iter 323 cleanup: list/delete loading points + bhattas created by the Loading sheet UI test (by id only)
import os, sys, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE}/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
h = {"Authorization": f"Bearer {r.json()['sessionToken']}"}
TRIPS = {"mwoi2axc-jgmojrj", "mwoi6o63-c6ed1i6"}
lps = requests.get(f"{API}/loading_points", headers=h, timeout=20).json()
for lp in lps:
    if "Nampally" in (lp.get("name") or ""):
        print("LP", lp.get("id"), lp.get("name"), lp.get("createdAt"))
bs = requests.get(f"{API}/driver_bhattas", headers=h, timeout=20).json()
for b in bs:
    if b.get("tripId") in TRIPS:
        print("BHATTA", b.get("id"), b.get("tripId"), b.get("amount"))
for i in sys.argv[1:]:
    kind, _id = i.split(":")
    coll = "loading_points" if kind == "lp" else "driver_bhattas"
    d = requests.delete(f"{API}/{coll}/{_id}", headers=h, timeout=20)
    print("DEL", coll, _id, d.status_code)
