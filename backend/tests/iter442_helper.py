# Iter 442 helper: list Ravi's drivers / expenses; snapshot & cleanup of TEST_ expenses by id
import json
import os
import sys
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"


def signin():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    return {"Authorization": f"Bearer {tok}"}


H = signin()
cmd = sys.argv[1]
if cmd == "drivers":
    r = requests.get(f"{API}/drivers", headers=H)
    for d in r.json():
        print(d.get("id"), d.get("name"), d.get("disabled"))
elif cmd == "snap":
    r = requests.get(f"{API}/expenses", headers=H)
    ids = [e["id"] for e in r.json()]
    json.dump(ids, open("/tmp/iter442_snap.json", "w"))
    print("expenses", len(ids))
elif cmd == "diff":
    before = set(json.load(open("/tmp/iter442_snap.json")))
    r = requests.get(f"{API}/expenses", headers=H)
    for e in r.json():
        if e["id"] not in before:
            print("NEW", e["id"], e.get("category"), e.get("amount"), e.get("driverId"), e.get("note"))
elif cmd == "delete":
    for i in sys.argv[2:]:
        r = requests.delete(f"{API}/expenses/{i}", headers=H)
        print("del", i, r.status_code)
