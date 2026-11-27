# Helper iter 439: snapshot / diff / restore Ravi's expenses, payments, supplier_purchases (Payment UI standard test).
import json
import os
import sys

import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
STATE = "/tmp/iter439_snap.json"
COLLS = ("expenses", "payments", "supplier_purchases")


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


def snap():
    H = signin()
    out = {c: get(H, c) for c in COLLS}
    json.dump(out, open(STATE, "w"))
    print({c: len(v) for c, v in out.items()})


def diff(restore=False):
    H = signin()
    orig = json.load(open(STATE))
    for c in COLLS:
        o = {r["id"]: r for r in orig[c]}
        n = {r["id"]: r for r in get(H, c)}
        for i, r in n.items():
            if i not in o:
                print(c, "NEW", json.dumps({k: r.get(k) for k in ("date", "category", "amount", "method", "mode", "paymentMethod", "driverId", "supervisorId", "supplierId", "customerId", "tripId", "note", "direction")}), i)
                if restore:
                    print("  delete", requests.delete(f"{API}/{c}/{i}", headers=H).status_code)
            elif json.dumps(r, sort_keys=True) != json.dumps(o[i], sort_keys=True):
                ch = [k for k in set(r) | set(o[i]) if r.get(k) != o[i].get(k)]
                print(c, "CHANGED", i, ch)
        for i in o:
            if i not in n:
                print(c, "MISSING", o[i].get("amount"), i)
    print("diff done")


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "snap":
        snap()
    elif cmd == "diff":
        diff()
    elif cmd == "restore":
        diff(True)
