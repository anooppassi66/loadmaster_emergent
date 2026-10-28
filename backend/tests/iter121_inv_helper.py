# Iteration 121 helper: inspect Ravi's invoices/customers/payments; cleanup TEST_ data
import json
import sys

import requests


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


B = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": "Bearer " + j["sessionToken"]}
cmd = sys.argv[1] if len(sys.argv) > 1 else "show"


def get(p):
    r = requests.get(B + "/api" + p, headers=H)
    return r.json()


if cmd == "show":
    custs = get("/customers")
    print("customers:", [(c["id"], c["name"], c.get("creditDays"), c.get("openingBalance"), c.get("advancePayment"), c.get("gstin")) for c in custs])
    qs = get("/quotes")
    for q in qs:
        print("quote", q["id"], q.get("documentType"), q.get("number"), q.get("customerId"), q.get("date"), q.get("total"), q.get("status"), q.get("billToName"))
    pays = get("/payments")
    for p in pays:
        print("pay", p["id"], p.get("customerId"), p.get("amount"), p.get("date"), p.get("invoiceId"), p.get("note") or p.get("notes"))
    trips = get("/trips")
    for t in trips:
        if t.get("customerId") == (sys.argv[2] if len(sys.argv) > 2 else "mvrhkqbz-emnml7k"):
            print("trip", t["id"], t.get("date"), t.get("amount"), t.get("invoicedInInvoiceId"))
elif cmd == "cleanup":
    for q in get("/quotes"):
        if "TEST_" in (q.get("notes") or "") or "TEST_" in (q.get("number") or ""):
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for p in get("/payments"):
        if "TEST_" in json.dumps(p):
            print("del pay", p["id"], requests.delete(B + f"/api/payments/{p['id']}", headers=H).status_code)
elif cmd == "mktrip":
    ts = get("/trips")
    src = next(t for t in ts if t["customerId"] == "mvlxy911-bn785vg")
    body = {k: v for k, v in src.items() if k not in ("id", "_id", "createdAt", "updatedAt", "invoicedInInvoiceId")}
    body.update({"customerId": "mvrhkqbz-emnml7k", "customerName": "Raky", "amount": 3000, "dcNo": "TEST_121",
                 "date": "2026-10-27T18:30:00.000Z"})
    r = requests.post(B + "/api/trips", json=body, headers=H)
    print(r.status_code, r.text[:300])
elif cmd == "deltrip":
    for t in get("/trips"):
        if t.get("dcNo") == "TEST_121":
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
elif cmd == "cleanraky":
    # remove test payments for Raky (created in iteration 121) + TEST_ trip + TEST_ quotes
    for p in get("/payments"):
        if p.get("customerId") == "mvrhkqbz-emnml7k":
            print("del pay", p["id"], p.get("receiptNo"), requests.delete(B + f"/api/payments/{p['id']}", headers=H).status_code)
    for t in get("/trips"):
        if t.get("dcNo") == "TEST_121":
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for q in get("/quotes"):
        if q.get("customerId") == "mvrhkqbz-emnml7k":
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    print("left pays", [p["id"] for p in get("/payments") if p.get("customerId") == "mvrhkqbz-emnml7k"],
          "trips", [t["id"] for t in get("/trips") if t.get("customerId") == "mvrhkqbz-emnml7k"],
          "quotes", [q["id"] for q in get("/quotes") if q.get("customerId") == "mvrhkqbz-emnml7k"])
