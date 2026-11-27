# Iter 443 helper: Driver Details cleanup — inspect Sand's expenses/trips/wallet, create & delete TEST_ expenses by id
import datetime
import json
import os
import sys
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
SAND = "mv25g46y-dbcc6lx"


def signin():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    return {"Authorization": f"Bearer {tok}"}


H = signin()
cmd = sys.argv[1]
if cmd == "info":
    today = datetime.date.today().isoformat()
    print("today", today)
    ex = [e for e in requests.get(f"{API}/expenses", headers=H).json() if e.get("driverId") == SAND]
    for e in sorted(ex, key=lambda x: x.get("date", "")):
        print("EXP", e["id"], e.get("date"), e.get("category"), e.get("amount"), e.get("paymentSource"), e.get("note"))
    tr = [t for t in requests.get(f"{API}/trips", headers=H).json() if t.get("driverId") == SAND]
    tr.sort(key=lambda t: t.get("date", ""), reverse=True)
    print("trips", len(tr), [(t["id"], t.get("date"), t.get("amount")) for t in tr[:3]])
    r = requests.get(f"{API}/drivers/{SAND}/balance", headers=H)
    print("balance", r.status_code, r.text[:300])
elif cmd == "create":
    today = datetime.date.today().isoformat()
    out = []
    for cat, amt in (("Salary Advance", 11), ("Fuel", 22)):
        r = requests.post(f"{API}/expenses", headers=H, json={
            "category": cat, "amount": amt, "date": today, "driverId": SAND,
            "note": f"TEST_iter443 {cat}", "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "paymentSource": "admin_paid",
        })
        print(cat, r.status_code, r.text[:200])
        out.append(r.json().get("id"))
    json.dump(out, open("/tmp/iter443_ids.json", "w"))
elif cmd == "delete":
    for i in json.load(open("/tmp/iter443_ids.json")):
        r = requests.delete(f"{API}/expenses/{i}", headers=H)
        print("del", i, r.status_code)
elif cmd == "create2":
    # Extra TEST rows: Driver Salary (salary section) + Driver Advance (trip wallet)
    today = datetime.date.today().isoformat()
    ids = json.load(open("/tmp/iter443_ids.json"))
    for cat, amt, src in (("Driver Salary", 5, "admin_paid"), ("Driver Advance", 7, "advance")):
        r = requests.post(f"{API}/expenses", headers=H, json={
            "category": cat, "amount": amt, "date": today, "driverId": SAND,
            "note": f"TEST_iter443 {cat}", "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "paymentSource": src,
        })
        print(cat, r.status_code, r.json().get("id"))
        ids.append(r.json().get("id"))
    json.dump(ids, open("/tmp/iter443_ids.json", "w"))
