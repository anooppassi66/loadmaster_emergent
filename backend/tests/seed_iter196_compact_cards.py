# UI seed for compact invoice cards (iteration 196): partial+CN, paid, draft, voided, long-name. Usage: python seed_iter196_compact_cards.py [seed|clean]
import sys
import datetime
import requests
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
ENV = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(ENV["MONGO_URL"].strip('"'))[ENV["DB_NAME"].strip('"')]
A = "mvrlsc83-iyunfoj"
TODAY = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()


def clean():
    ids = [c["id"] for c in db.credit_notes.find({"invoiceId": {"$regex": "^TEST196_"}})]
    db.credit_note_refunds.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_notes.delete_many({"id": {"$in": ids}})
    db.payments.delete_many({"id": {"$regex": "^TEST196_"}})
    db.quotes.delete_many({"id": {"$regex": "^TEST196_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST196_"}})
    print("cleaned", len(ids))


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    item = [{"name": "Gravel", "description": "20mm", "hsn": "2517", "qty": 10, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}]
    # key, status, payment, cn_total, voided, name
    rows = [
        ("partial", "sent", 3000, 2100, False, "TEST196 Partial CN Customer"),
        ("paid", "sent", 10500, 0, False, "TEST196 Paid Customer"),
        ("draft", "draft", 0, 0, False, "TEST196 Draft Customer"),
        ("void", "sent", 0, 0, True, "TEST196 Void Customer"),
        ("long", "sent", 0, 0, False, "TEST196 Sri Venkateswara Aggregates And Infrastructure Private Limited"),
    ]
    out = {}
    for i, (k, st, pay, cn, voided, name) in enumerate(rows):
        cid = f"TEST196_c{i}"
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name}, headers=h).raise_for_status()
        inv = {"id": f"TEST196_inv{i}", "adminId": A, "number": f"INV-T196{i}", "documentType": "invoice", "status": st,
               "date": TODAY, "customerId": cid, "billToName": name, "billToGstin": "36AABCU9603R1ZX", "items": item,
               "subTotal": 10000, "cgstAmount": 250, "sgstAmount": 250, "igstAmount": 0, "total": 10500}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        if pay:
            requests.post(f"{BASE}/api/payments", json={"id": f"TEST196_pay{i}", "adminId": A, "customerId": cid, "date": TODAY,
                                                       "amount": pay, "method": "Cash", "invoiceId": inv["id"]}, headers=h).raise_for_status()
        if cn:
            c = requests.post(f"{BASE}/api/credit_notes", json={
                "adminId": A, "number": f"CN-T196{i}", "date": TODAY, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
                "invoiceDate": TODAY, "customerId": cid, "billToName": name, "reason": "discount", "items": [],
                "subTotal": 2000, "cgstAmount": 50, "sgstAmount": 50, "igstAmount": 0, "total": cn}, headers=h)
            print("cn", c.status_code, c.text[:120])
        if voided:
            db.quotes.update_one({"id": inv["id"]}, {"$set": {"voided": True, "voidReason": "TEST196", "voidedAt": TODAY}})
        out[k] = inv["id"]
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
