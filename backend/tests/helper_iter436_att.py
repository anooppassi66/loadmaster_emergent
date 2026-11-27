# Helper iter 436: snapshot / diff / restore attendance for Ravi's drivers (Sand, Ramesh) — attendance UI polish test.
import json
import os
import sys

import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
STATE = "/tmp/iter436_att.json"
DRIVERS = {"mv25g46y-dbcc6lx": "Sand", "mv4yn6ii-042nagj": "Ramesh"}


def signin():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


def fetch(H):
    rows = requests.get(f"{API}/attendances", headers=H).json()
    if isinstance(rows, dict):
        rows = rows.get("attendances") or rows.get("items") or []
    return [r for r in rows if r.get("driverId") in DRIVERS]


def snap():
    H = signin()
    rows = fetch(H)
    json.dump(rows, open(STATE, "w"))
    for r in sorted(rows, key=lambda x: x["date"]):
        if r["date"] >= "2026-10-01":
            print(DRIVERS[r["driverId"]], r["date"], r["status"], r["id"])
    print("total", len(rows))


def diff(restore=False):
    H = signin()
    orig = {r["id"]: r for r in json.load(open(STATE))}
    now = {r["id"]: r for r in fetch(H)}
    for i, r in now.items():
        if i not in orig:
            print("NEW", DRIVERS[r["driverId"]], r["date"], r["status"], i)
            if restore:
                print(" delete", requests.delete(f"{API}/attendances/{i}", headers=H).status_code)
        elif r["status"] != orig[i]["status"]:
            print("CHANGED", DRIVERS[r["driverId"]], r["date"], orig[i]["status"], "->", r["status"], i)
            if restore:
                print(" patch", requests.patch(f"{API}/attendances/{i}", headers=H, json={"status": orig[i]["status"]}).status_code)
    for i, r in orig.items():
        if i not in now:
            print("MISSING", DRIVERS[r["driverId"]], r["date"], r["status"], i)
            if restore:
                body = {k: r[k] for k in ("driverId", "date", "status") if k in r}
                print(" recreate", requests.post(f"{API}/attendances", headers=H, json=body).status_code)
    print("diff done")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "snap":
        snap()
    elif cmd == "diff":
        diff()
    elif cmd == "restore":
        diff(True)
