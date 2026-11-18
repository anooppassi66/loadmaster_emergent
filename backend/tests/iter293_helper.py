# Iteration 293 helper: create/list/cleanup ₹1 TEST driver advance + settlements for Sand (Ravi tenant)
import os
import sys
import json
import requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
DRIVER = "mv25g46y-dbcc6lx"


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288"})
    r.raise_for_status()
    j = r.json()
    return j.get("token") or j.get("sessionToken") or j.get("session", {}).get("token")


def items(r):
    j = r.json()
    return j if isinstance(j, list) else j.get("items", [])


def main():
    h = {"Authorization": f"Bearer {token()}"}
    cmd = sys.argv[1]
    if cmd == "create":
        body = {"date": sys.argv[2], "category": "Driver Advance", "amount": 1,
                "note": "TEST_iter293 advance", "driverId": DRIVER,
                "paymentMethod": sys.argv[3] if len(sys.argv) > 3 else "UPI",
                "paymentSource": "advance", "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "createdByUserId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"}
        r = requests.post(f"{BASE}/api/expenses", json=body, headers=h)
        print(r.status_code, r.text[:300])
    elif cmd == "list":
        ex = items(requests.get(f"{BASE}/api/expenses", headers=h))
        for e in ex:
            if e.get("driverId") == DRIVER:
                print(json.dumps({k: e.get(k) for k in ["id", "date", "category", "amount", "paymentMethod", "note", "advanceDate"]}))
    elif cmd == "delete":
        for i in sys.argv[2:]:
            d = requests.delete(f"{BASE}/api/expenses/{i}", headers=h)
            print(i, d.status_code)
    elif cmd == "patch":
        r = requests.put(f"{BASE}/api/expenses/{sys.argv[2]}", json={"paymentMethod": sys.argv[3]}, headers=h)
        print(r.status_code, r.text[:200])




# Supervisor ledger helpers (Gopi)
def sup(cmd, *args):
    h = {"Authorization": f"Bearer {token()}"}
    SUP = "mvqhp4a5-dq5zcby"
    ADM = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
    if cmd == "create":
        typ, method, amt = args
        body = {"adminId": ADM, "supervisorId": SUP, "type": typ, "amount": float(amt), "date": "2026-11-18",
                "note": f"TEST_iter293 {method}", "paymentMethod": method, "givenBy": "TEST_agent",
                "createdByUserId": ADM}
        r = requests.post(f"{BASE}/api/supervisor_ledger", json=body, headers=h)
        print(r.status_code, r.json().get("id") if r.ok else r.text[:200])
    elif cmd == "list":
        for e in items(requests.get(f"{BASE}/api/supervisor_ledger", headers=h)):
            if e.get("supervisorId") == SUP:
                print(e.get("id"), e.get("date"), e.get("type"), e.get("amount"), e.get("paymentMethod"), e.get("note"))
    elif cmd == "delete":
        for i in args:
            print(i, requests.delete(f"{BASE}/api/supervisor_ledger/{i}", headers=h).status_code)


if len(sys.argv) > 1 and sys.argv[1] == "sup":
    sup(*sys.argv[2:])

if __name__ == "__main__" and sys.argv[1] != "sup":
    main()
