# Seed / cleanup TEST_ data for iteration 183 UI checks (GST report CNs). Usage: python seed_iter183_ui.py [seed|clean]
import sys
import datetime
import requests
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
ENV = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(ENV["MONGO_URL"].strip('"'))[ENV["DB_NAME"].strip('"')]
A = "mvrlsc83-iyunfoj"
TODAY = datetime.date.today().isoformat()


def clean():
    ids = [c["id"] for c in db.credit_notes.find({"invoiceId": {"$regex": "^TEST183_"}})]
    db.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_notes.delete_many({"id": {"$in": ids}})
    db.quotes.delete_many({"id": {"$regex": "^TEST183_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST183_"}})
    print("cleaned", len(ids))


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    custs = [("TEST183_c1", "TEST_CDNR Cust", "36ABCDE1234F1Z5"), ("TEST183_c2", "TEST_CDNUR Cust", "")]
    out = {}
    for i, (cid, name, gstin) in enumerate(custs):
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name, "gstin": gstin}, headers=h).raise_for_status()
        inv = {"id": f"TEST183_inv{i}", "adminId": A, "number": f"INV-T183{i}", "documentType": "invoice", "status": "sent",
               "date": TODAY, "customerId": cid, "billToName": name, "billToGstin": gstin,
               "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
               "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        cn = {"adminId": A, "number": "CN-101", "date": TODAY, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
              "invoiceDate": TODAY, "customerId": cid, "billToName": name, "billToGstin": gstin, "reason": "discount",
              "items": [], "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}
        c = requests.post(f"{BASE}/api/credit_notes", json=cn, headers=h)
        c.raise_for_status()
        out[name] = c.json()["number"]
    # a cancelled CN on c1 -> must be excluded from GST report
    cn = {"adminId": A, "number": "CN-150", "date": TODAY, "invoiceId": "TEST183_inv0", "invoiceNumber": "INV-T1830",
          "customerId": "TEST183_c1", "billToName": "TEST_CDNR Cust", "billToGstin": "36ABCDE1234F1Z5", "reason": "discount",
          "items": [], "subTotal": 100, "cgstAmount": 2.5, "sgstAmount": 2.5, "total": 105}
    c = requests.post(f"{BASE}/api/credit_notes", json=cn, headers=h).json()
    requests.patch(f"{BASE}/api/credit_notes/{c['id']}", json={"status": "cancelled", "cancelReason": "TEST dup"}, headers=h).raise_for_status()
    out["cancelled"] = c["number"]
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
