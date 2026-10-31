# UI seed for Credit Note Phase 3 (refunds / GST lock) — iteration 184. Usage: python seed_iter184_ui.py [seed|clean]
import sys
import datetime
import requests
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
ENV = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(ENV["MONGO_URL"].strip('"'))[ENV["DB_NAME"].strip('"')]
A = "mvrlsc83-iyunfoj"
TODAY = datetime.date.today().isoformat()
OLD = (datetime.date.today().replace(day=1) - datetime.timedelta(days=20)).isoformat()  # previous month


def clean():
    ids = [c["id"] for c in db.credit_notes.find({"invoiceId": {"$regex": "^TEST184_"}})]
    db.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_note_refunds.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_notes.delete_many({"id": {"$in": ids}})
    db.payments.delete_many({"id": {"$regex": "^TEST184_"}})
    db.quotes.delete_many({"customerId": {"$regex": "^TEST184_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST184_"}})
    db.business_settings.update_one({"_id": A}, {"$set": {"gstLockedUntil": ""}})
    print("cleaned", len(ids))


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    out = {}
    for i, (cid, name, date, paid) in enumerate([
        ("TEST184_c1", "TEST184 Adv Cust", TODAY, True),
        ("TEST184_c2", "TEST184 Due Cust", TODAY, False),
        ("TEST184_c2", "TEST184 Due Cust", OLD, False),
    ]):
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name}, headers=h)
        inv = {"id": f"TEST184_inv{i}", "adminId": A, "number": f"INV-T184{i}", "documentType": "invoice", "status": "sent",
               "date": date, "customerId": cid, "billToName": name,
               "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
               "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        if paid:
            requests.post(f"{BASE}/api/payments", json={"id": f"TEST184_pay{i}", "adminId": A, "customerId": cid, "date": date,
                                                       "amount": 1050, "method": "Cash", "invoiceId": inv["id"]}, headers=h).raise_for_status()
        cn = {"adminId": A, "number": f"CN-18{i}", "date": date, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
              "invoiceDate": date, "customerId": cid, "billToName": name, "reason": "discount",
              "items": [], "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}
        c = requests.post(f"{BASE}/api/credit_notes", json=cn, headers=h)
        c.raise_for_status()
        out[inv["number"]] = (c.json()["number"], c.json()["id"], date)
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
