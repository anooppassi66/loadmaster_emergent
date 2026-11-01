# UI seed for Invoice Card footer ledger (Grand Total / CN / Received / Balance Due) — iteration 192. Usage: python seed_iter192_invoice_card.py [seed|clean]
import sys
import datetime
import requests
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
ENV = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(ENV["MONGO_URL"].strip('"'))[ENV["DB_NAME"].strip('"')]
A = "mvrlsc83-iyunfoj"
TODAY = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()  # newest -> top of list


def clean():
    ids = [c["id"] for c in db.credit_notes.find({"invoiceId": {"$regex": "^TEST192_"}})]
    db.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_notes.delete_many({"id": {"$in": ids}})
    db.payments.delete_many({"id": {"$regex": "^TEST192_"}})
    db.quotes.delete_many({"id": {"$regex": "^TEST192_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST192_"}})
    print("cleaned", len(ids))


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    # (key, items, sub, cgst, sgst, igst, total, gstin, status, cn(total,sub,tax), payment)
    rows = [
        ("cn", [{"name": "Robo Sand", "description": "", "hsn": "2517", "qty": 23.68, "rate": 800, "cgstPct": 2.5, "sgstPct": 2.5}], 18944, 473.6, 473.6, 0, 19891.2,
         "36AABCU9603R1ZX", "sent", (2486.4, 2368, 59.2), 0),
        ("cnpay", [{"name": "Robo Sand", "description": "", "hsn": "2517", "qty": 23.68, "rate": 800, "cgstPct": 2.5, "sgstPct": 2.5}], 18944, 473.6, 473.6, 0, 19891.2,
         "36AABCU9603R1ZX", "sent", (2486.4, 2368, 59.2), 5000),
        ("big", [{"name": "Premium Washed M-Sand Extra Long Item Name", "description": "", "hsn": "2517", "qty": 99999, "rate": 999.99, "igstPct": 18}], 99998000.01, 0, 0, 17999640.0, 117997640.01,
         "29ABCDE1234F1Z5", "sent", (1234567.89, 1046244.0, 188323.89), 7654321.12),
        ("draft", [{"name": "Gravel", "description": "", "hsn": "2517", "qty": 10, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}], 10000, 250, 250, 0, 10500, "", "draft", None, 0),
        ("paid", [{"name": "Dust", "description": "", "hsn": "2517", "qty": 5, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}], 5000, 125, 125, 0, 5250, "", "sent", None, 5250),
    ]
    out = {}
    for i, (k, items, sub, cg, sg, ig, tot, gstin, st, cn, pay) in enumerate(rows):
        cid = f"TEST192_c{i}"
        name = f"TEST192 {k} Customer"
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name}, headers=h).raise_for_status()
        inv = {"id": f"TEST192_inv{i}", "adminId": A, "number": f"INV-T192{i}", "documentType": "invoice", "status": st,
               "date": TODAY, "customerId": cid, "billToName": name, "billToGstin": gstin, "items": items,
               "subTotal": sub, "cgstAmount": cg, "sgstAmount": sg, "igstAmount": ig, "total": tot}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        if pay:
            requests.post(f"{BASE}/api/payments", json={"id": f"TEST192_pay{i}", "adminId": A, "customerId": cid, "date": TODAY,
                                                       "amount": pay, "method": "Cash", "invoiceId": inv["id"]}, headers=h).raise_for_status()
        if cn:
            half = round(cn[2] / 2, 2) if not ig else 0
            c = requests.post(f"{BASE}/api/credit_notes", json={
                "adminId": A, "number": f"CN-T192{i}", "date": TODAY, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
                "invoiceDate": TODAY, "customerId": cid, "billToName": name, "reason": "discount", "items": [],
                "subTotal": cn[1], "cgstAmount": half, "sgstAmount": half, "igstAmount": cn[2] if ig else 0, "total": cn[0]}, headers=h)
            if c.status_code >= 300:
                print("CN fail", k, c.status_code, c.text[:200])
        out[k] = inv["id"]
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
