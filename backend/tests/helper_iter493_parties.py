# Helper iter 493: seed / cleanup TEST_ suppliers (+1 purchase) for Ravi — Parties unified UI test.
import json
import os
import sys
import uuid

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
ST = "/tmp/iter493.json"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('sessionToken') or d.get('token')}"}
ADMIN = d["id"]

if sys.argv[1] == "seed":
    a = "TEST_sup_" + uuid.uuid4().hex[:8]
    b = "TEST_sup_" + uuid.uuid4().hex[:8]
    p = "TEST_sp_" + uuid.uuid4().hex[:8]
    for sid, name, ph in ((a, "TEST_Zeta Quarry", "9000049301"), (b, "TEST_Alpha Plant", "9000049302")):
        r = requests.post(f"{API}/customers", headers=H, json={"id": sid, "adminId": ADMIN, "name": name,
                                                               "phone": ph, "partyType": "supplier", "openingBalance": 0})
        print("sup", r.status_code, r.text[:120])
    r = requests.post(f"{API}/supplier_purchases", headers=H, json={"id": p, "adminId": ADMIN, "supplierId": a,
                                                                     "amount": 5000, "date": "2026-12-01T10:00:00.000Z", "note": "TEST_ purchase"})
    print("purchase", r.status_code, r.text[:120])
    json.dump({"a": a, "b": b, "p": p}, open(ST, "w"))
elif sys.argv[1] == "list":
    sups = [c for c in requests.get(f"{API}/customers", headers=H).json() if c.get("partyType") == "supplier"]
    for c in sups:
        print(c["id"], c["name"], c.get("phone"))
elif sys.argv[1] == "delete":
    s = json.load(open(ST))
    print("del purchase", requests.delete(f"{API}/supplier_purchases/{s['p']}", headers=H).status_code)
    for k in ("a", "b"):
        print("del", s[k], requests.delete(f"{API}/customers/{s[k]}", headers=H).status_code)
    for extra in sys.argv[2:]:
        print("del extra", extra, requests.delete(f"{API}/customers/{extra}", headers=H).status_code)
