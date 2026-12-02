# Helper iter 494: seed / cleanup TEST_ supplier + large manual purchase (qty/rate) + payment for Ravi — ledger card layout test.
import json
import os
import sys
import uuid

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
ST = "/tmp/iter494.json"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('sessionToken') or d.get('token')}"}
ADMIN = d["id"]

if sys.argv[1] == "seed":
    a = "TEST_sup_" + uuid.uuid4().hex[:8]
    p = "TEST_sp_" + uuid.uuid4().hex[:8]
    p2 = "TEST_sp_" + uuid.uuid4().hex[:8]
    pay = "TEST_pay_" + uuid.uuid4().hex[:8]
    r = requests.post(f"{API}/customers", headers=H, json={"id": a, "adminId": ADMIN, "name": "TEST_Ledger Card Supplier",
                                                           "phone": "9000049401", "partyType": "supplier", "openingBalance": 0})
    print("sup", r.status_code, r.text[:120])
    r = requests.post(f"{API}/supplier_purchases", headers=H, json={
        "id": p, "adminId": ADMIN, "supplierId": a, "amount": 201479.50, "qty": 115.131, "unit": "Ton", "rate": 1750,
        "date": "2026-12-10T10:00:00.000Z", "note": "TEST_ 20mm metal from Kondapur crusher long note to check truncation"})
    print("purchase", r.status_code, r.text[:120])
    r = requests.post(f"{API}/supplier_purchases", headers=H, json={
        "id": p2, "adminId": ADMIN, "supplierId": a, "amount": 4500, "date": "2026-12-09T10:00:00.000Z", "note": "TEST_ small"})
    print("purchase2", r.status_code, r.text[:120])
    r = requests.post(f"{API}/payments", headers=H, json={
        "id": pay, "adminId": ADMIN, "customerId": a, "amount": 50000, "direction": "out", "method": "UPI",
        "note": "TEST_ pay", "date": "2026-12-10T12:00:00.000Z"})
    print("payment", r.status_code, r.text[:160])
    json.dump({"a": a, "p": p, "p2": p2, "pay": pay}, open(ST, "w"))
elif sys.argv[1] == "delete":
    s = json.load(open(ST))
    print("del pay", requests.delete(f"{API}/payments/{s['pay']}", headers=H).status_code)
    for k in ("p", "p2"):
        print("del purchase", requests.delete(f"{API}/supplier_purchases/{s[k]}", headers=H).status_code)
    print("del sup", requests.delete(f"{API}/customers/{s['a']}", headers=H).status_code)
    print("get after", requests.get(f"{API}/customers/{s['a']}", headers=H).status_code)
elif sys.argv[1] == "custs":
    # read-only: list Ravi customers with trip counts
    cs = requests.get(f"{API}/customers", headers=H).json()
    ts = requests.get(f"{API}/trips", headers=H).json()
    for c in cs:
        if c.get("partyType") == "supplier":
            continue
        n = sum(1 for t in ts if t.get("customerId") == c["id"])
        print(c["id"], c["name"], n)
