# Seed/cleanup helper for iteration 241 UI tests: python seed_iter241_delguard.py seed|cleanup|status
import sys
import requests
from pymongo import MongoClient

for line in open("/app/frontend/.env"):
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
ENV = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
mdb = MongoClient(ENV["MONGO_URL"].strip('"'))[ENV["DB_NAME"].strip('"')]
ADMIN_ID = "mvrlsc83-iyunfoj"
CUST = "TEST_cust_dg241"


def H():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}


def inv(iid, num):
    return {"id": iid, "adminId": ADMIN_ID, "number": num, "documentType": "invoice", "status": "sent",
            "date": "2026-01-20", "customerId": CUST, "billToName": "TEST_DelGuard Cust",
            "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050}


if sys.argv[1] == "seed":
    h = H()
    print(requests.post(f"{BASE_URL}/api/customers", json={"id": CUST, "adminId": ADMIN_ID, "name": "TEST_DelGuard Cust"}, headers=h).status_code)
    for iid, num in (("TEST_dgC", "TEST-DG-C"), ("TEST_dgD", "TEST-DG-D"), ("TEST_dgE", "TEST-DG-E")):
        print(iid, requests.post(f"{BASE_URL}/api/quotes", json=inv(iid, num), headers=h).status_code)
    r = requests.post(f"{BASE_URL}/api/credit_notes", json={"id": "TEST_dgCN", "adminId": ADMIN_ID, "number": "CN-991", "date": "2026-01-21",
        "invoiceId": "TEST_dgE", "invoiceNumber": "TEST-DG-E", "customerId": CUST, "billToName": "TEST_DelGuard Cust",
        "reason": "Discount", "items": [], "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}, headers=h)
    print("cn", r.status_code, r.json().get("number"))
elif sys.argv[1] == "cancelcn":
    r = requests.patch(f"{BASE_URL}/api/credit_notes/TEST_dgCN", json={"status": "cancelled", "cancelReason": "TEST"}, headers=H())
    print(r.status_code)
elif sys.argv[1] == "status":
    for q in mdb.quotes.find({"customerId": CUST}, {"_id": 0, "id": 1, "deleted": 1}):
        print(q)
    print(mdb.quotes.find_one({"id": "inv-mvz46dgw"}, {"_id": 0, "number": 1, "deleted": 1}))
    print(mdb.credit_notes.find_one({"number": "CN-189", "adminId": ADMIN_ID}, {"_id": 0, "status": 1}))
    print(mdb.credit_notes.find_one({"id": "TEST_dgCN"}, {"_id": 0, "status": 1}))
else:
    mdb.credit_note_audit.delete_many({"creditNoteId": "TEST_dgCN"})
    mdb.credit_notes.delete_many({"customerId": CUST})
    mdb.quotes.delete_many({"customerId": CUST})
    mdb.customers.delete_many({"id": CUST})
    print("cleaned")
