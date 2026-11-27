# Helper iter 437: snapshot / diff / restore expenses for Ravi (Trip Advance vs Salary Advance split test).
import json
import os
import sys

import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
STATE = "/tmp/iter437_exp.json"


def signin():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


def get(H, coll):
    rows = requests.get(f"{API}/{coll}", headers=H).json()
    if isinstance(rows, dict):
        rows = rows.get(coll) or rows.get("items") or []
    return rows


def info():
    H = signin()
    drivers = get(H, "drivers")
    trips = get(H, "trips")
    exps = get(H, "expenses")
    for d in drivers:
        dt = [t for t in trips if t.get("driverId") == d["id"]]
        de = [e for e in exps if e.get("driverId") == d["id"]]
        print(d["id"], d.get("name"), "disabled" if d.get("disabled") else "", "trips", len(dt), "exp", len(de))
        for e in de[-6:]:
            print("   ", e.get("date"), e.get("category"), e.get("amount"), e.get("tripId"), e.get("note"))
    print("expenses total", len(exps))


def snap():
    H = signin()
    rows = get(H, "expenses")
    json.dump(rows, open(STATE, "w"))
    print("snap expenses", len(rows))


def diff(restore=False):
    H = signin()
    orig = {r["id"]: r for r in json.load(open(STATE))}
    now = {r["id"]: r for r in get(H, "expenses")}
    for i, r in now.items():
        if i not in orig:
            print("NEW", json.dumps({k: r.get(k) for k in ("date", "category", "amount", "driverId", "tripId", "note", "advanceDate")}), i)
            if restore:
                print(" delete", requests.delete(f"{API}/expenses/{i}", headers=H).status_code)
    for i in orig:
        if i not in now:
            print("MISSING", orig[i].get("category"), orig[i].get("amount"), i)
    print("diff done")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "info":
        info()
    elif cmd == "snap":
        snap()
    elif cmd == "diff":
        diff()
    elif cmd == "restore":
        diff(True)
