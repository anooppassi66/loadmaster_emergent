# Iteration 127 helper: setup TEST_ GST invoice + linked partial payment for Raky; show; cleanup ONLY TEST_127 data
import datetime
import json
import sys

import requests


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


B = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288"}).json()
UID = (j.get("user") or j)["id"]
H = {"Authorization": "Bearer " + j["sessionToken"], "X-User-Id": UID}
RAKY = "mvrhkqbz-emnml7k"
cmd = sys.argv[1] if len(sys.argv) > 1 else "show"
get = lambda p: requests.get(B + "/api" + p, headers=H).json()

if cmd == "setup":
    today = datetime.date.today().isoformat()
    body = {"id": "test127-ui-inv", "adminId": UID, "number": sys.argv[2] if len(sys.argv) > 2 else "INV-001",
            "documentType": "invoice", "status": "sent", "date": today, "customerId": RAKY, "billToName": "Raky",
            "billToGstin": "NVVVVVBBVBBBBBH", "placeOfSupply": "Telangana",
            "items": [{"name": "Sand", "hsn": "2505", "qty": 2, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5},
                      {"name": "Metal", "hsn": "2517", "qty": 1, "rate": 500, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 2500, "cgstAmount": 62.5, "sgstAmount": 62.5, "total": 2625, "notes": "TEST_127",
            "createdAt": datetime.datetime.utcnow().isoformat() + "Z"}
    print("inv", requests.post(B + "/api/quotes", json=body, headers=H).status_code)
    pay = {"id": "test127-ui-pay", "adminId": UID, "customerId": RAKY, "date": today, "amount": 1000,
           "method": "cash", "note": "TEST_127 partial", "invoiceId": "test127-ui-inv",
           "createdAt": datetime.datetime.utcnow().isoformat() + "Z"}
    r = requests.post(B + "/api/payments", json=pay, headers=H)
    print("pay", r.status_code, r.text[:200])
elif cmd == "show":
    for q in get("/quotes"):
        print("quote", q["id"], q.get("number"), q.get("customerId"), q.get("total"), q.get("status"),
              q.get("voided"), q.get("voidReason"), q.get("notes"))
    for p in get("/payments"):
        if p.get("customerId") == RAKY:
            print("pay", p["id"], p.get("amount"), p.get("invoiceId"), p.get("receiptNo"), p.get("note"))
    for t in get("/trips"):
        if t.get("invoicedInInvoiceId"):
            print("trip-invoiced", t["id"], t.get("invoicedInInvoiceId"))
elif cmd == "cleanup":
    for q in get("/quotes"):
        if "TEST_127" in (q.get("notes") or "") or q["id"].startswith("test127"):
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for p in get("/payments"):
        if "TEST_127" in json.dumps(p) or p["id"].startswith("test127"):
            print("del pay", p["id"], requests.delete(B + f"/api/payments/{p['id']}", headers=H).status_code)
