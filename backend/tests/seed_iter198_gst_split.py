# UI seed for invoice card GST split (iteration 198): intra (CGST/SGST), inter (IGST), BOS, legacy (no split). Usage: python seed_iter198_gst_split.py [seed|clean]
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
    db.quotes.delete_many({"id": {"$regex": "^TEST198_"}})
    db.customers.delete_many({"id": {"$regex": "^TEST198_"}})
    print("cleaned")


def seed():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
    item = [{"name": "Gravel", "description": "20mm", "hsn": "2517", "qty": 10, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}]
    rows = [
        ("intra", dict(cgstAmount=250, sgstAmount=250, igstAmount=0, total=10500)),
        ("inter", dict(cgstAmount=0, sgstAmount=0, igstAmount=500, total=10500)),
        ("bos", dict(cgstAmount=0, sgstAmount=0, igstAmount=0, total=10000, billOfSupply=True)),
        ("legacy", dict(total=10500)),
    ]
    out = {}
    for i, (k, extra) in enumerate(rows):
        cid = f"TEST198_c{i}"
        name = f"TEST198 {k.title()} Customer"
        requests.post(f"{BASE}/api/customers", json={"id": cid, "adminId": A, "name": name}, headers=h).raise_for_status()
        inv = {"id": f"TEST198_inv{i}", "adminId": A, "number": f"INV-T198{i}", "documentType": "invoice", "status": "sent",
               "date": TODAY, "customerId": cid, "billToName": name, "billToGstin": "36AABCU9603R1ZX", "items": item,
               "subTotal": 10000, **extra}
        requests.post(f"{BASE}/api/quotes", json=inv, headers=h).raise_for_status()
        if k == "legacy":
            db.quotes.update_one({"id": inv["id"]}, {"$unset": {"cgstAmount": "", "sgstAmount": "", "igstAmount": ""}})
        out[k] = inv["id"]
    print(out)


(seed if (sys.argv[1:] or ["seed"])[0] == "seed" else clean)()
