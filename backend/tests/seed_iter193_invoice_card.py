# UI seed for Invoice Card ledger re-verify (iteration 193): CN refund net, cancelled CN, item w/o description/hsn, crore case. Usage: python seed_iter193_invoice_card.py [seed|clean]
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
    ids = [c["id"] for c in db.credit_notes.find({"invoiceId": {"$regex": "^TEST193_"}})]
    db.credit_note_refunds.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    db.credit_notes.delete_many({"id": {"$in": ids}})
    db.payments.delete_many({"id": {"$regex": "^TEST193_"}})
    db.quotes.delete_many({"id": {"$regex": "^TEST193_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST193_"}})
    print("cleaned", len(ids))


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    it = lambda n, q, rt, **k: {"name": n, "description": "", "hsn": "2517", "qty": q, "rate": rt, **k}
    # key, items, sub, cg, sg, ig, total, gstin, cns[(total, sub, tax, refund, cancel)], payment
    rows = [
        ("refund", [it("Gravel", 10, 1000, cgstPct=2.5, sgstPct=2.5)], 10000, 250, 250, 0, 10500, "36AABCU9603R1ZX",
         [(2100, 2000, 100, 1000, False), (500, 476.19, 23.81, 0, True)], 3000),
        ("big", [it("Premium Washed M-Sand Extra Long Item Name", 99999, 999.99, igstPct=18)], 99998000.01, 0, 0, 17999640.0, 117997640.01,
         "29ABCDE1234F1Z5", [(1234567.89, 1046244.0, 188323.89, 0, False)], 7654321.12),
        ("nodesc", [{"name": "Plain Item", "qty": 2, "rate": 500, "cgstPct": 2.5, "sgstPct": 2.5}], 1000, 25, 25, 0, 1050, "", [], 0),
    ]
    out = {}
    for i, (k, items, sub, cg, sg, ig, tot, gstin, cns, pay) in enumerate(rows):
        cid = f"TEST193_c{i}"
        name = f"TEST193 {k} Customer"
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name}, headers=h).raise_for_status()
        inv = {"id": f"TEST193_inv{i}", "adminId": A, "number": f"INV-T193{i}", "documentType": "invoice", "status": "sent",
               "date": TODAY, "customerId": cid, "billToName": name, "billToGstin": gstin, "items": items,
               "subTotal": sub, "cgstAmount": cg, "sgstAmount": sg, "igstAmount": ig, "total": tot}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        if pay:
            requests.post(f"{BASE}/api/payments", json={"id": f"TEST193_pay{i}", "adminId": A, "customerId": cid, "date": TODAY,
                                                       "amount": pay, "method": "Cash", "invoiceId": inv["id"]}, headers=h).raise_for_status()
        for j, (ctot, csub, ctax, refund, cancel) in enumerate(cns):
            half = round(ctax / 2, 2) if not ig else 0
            c = requests.post(f"{BASE}/api/credit_notes", json={
                "adminId": A, "number": f"CN-T193{i}{j}", "date": TODAY, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
                "invoiceDate": TODAY, "customerId": cid, "billToName": name, "reason": "discount", "items": [],
                "subTotal": csub, "cgstAmount": half, "sgstAmount": half, "igstAmount": ctax if ig else 0, "total": ctot}, headers=h)
            if c.status_code >= 300:
                print("CN fail", k, c.status_code, c.text[:200])
                continue
            cnid = c.json()["id"]
            if refund:
                rr = requests.post(f"{BASE}/api/credit_note_refunds", json={"adminId": A, "creditNoteId": cnid, "customerId": cid,
                                                                             "amount": refund, "date": TODAY, "method": "Cash"}, headers=h)
                print("refund", rr.status_code, rr.text[:150])
            if cancel:
                pr = requests.patch(f"{BASE}/api/credit_notes/{cnid}", json={"status": "cancelled", "cancelReason": "TEST193"}, headers=h)
                print("cancel", pr.status_code, pr.text[:150])
        out[k] = inv["id"]
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
