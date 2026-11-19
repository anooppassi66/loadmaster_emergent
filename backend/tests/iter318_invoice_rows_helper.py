# Iteration 318 — seed/cleanup TEST_ invoices (overdue/today/paid/draft/BOS/CN/long-name/partial-target) under Ravi for the compact Invoices list redesign. Args: seed | cleanup
import os, sys, json, requests
from datetime import date, timedelta

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
today = date.today()
D = lambda n: (today + timedelta(days=n)).isoformat()
STATE = "/tmp/iter318_ids.json"


def inv(num, qty, cust, name, d=0, due=0, **kw):
    sub = qty * 1000
    body = {"number": num, "adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent",
            "date": D(d), "dueDate": D(due), "customerId": cust, "billToName": name, "billToGstin": "36CBWPA2030B1Z6",
            "billToAddress": "Plot 5, Miyapur, Hyderabad 500049", "placeOfSupply": "Telangana (36)",
            "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": qty, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": sub, "cgstAmount": qty * 25, "sgstAmount": qty * 25, "igstAmount": 0, "total": sub * 1.05}
    body.update(kw)
    return body


cmd = sys.argv[1] if len(sys.argv) > 1 else "seed"
if cmd == "cleanup":
    st = json.load(open(STATE))
    for cn in st.get("cns", []):
        print("del cn", cn, s.delete(f"{BASE}/api/credit_notes/{cn}").status_code)
    for p in s.get(f"{BASE}/api/payments").json():
        if p.get("invoiceId") in st["inv"].values() or str(p.get("note", "")).startswith("TEST_318"):
            print("del pay", p["id"], s.delete(f"{BASE}/api/payments/{p['id']}").status_code)
    for k, iid in st["inv"].items():
        print("del inv", k, s.delete(f"{BASE}/api/quotes/{iid}").status_code)
    for c in st["cust"]:
        print("del cust", c, s.delete(f"{BASE}/api/customers/{c}").status_code)
else:
    long_name = "TEST_318 Sri Venkateswara Constructions and Infrastructure Developers Private Limited"
    c1 = s.post(f"{BASE}/api/customers", json={"name": "TEST_318 Zeta", "creditDays": 0, "adminId": A}).json()["id"]
    c2 = s.post(f"{BASE}/api/customers", json={"name": long_name, "creditDays": 0, "adminId": A}).json()["id"]
    out = {}
    for key, body in {
        "overdue": inv("INV-T318-OVD", 10, c1, "TEST_318 Zeta", d=-20, due=-5),
        "today": inv("INV-T318-TDY", 30, c1, "TEST_318 Zeta", d=-2, due=0),
        "partial": inv("INV-T318-PRT", 40, c1, "TEST_318 Zeta", d=-3, due=7),
        "paid": inv("INV-T318-PAID", 5, c1, "TEST_318 Zeta", d=-4, due=5),
        "draft": inv("INV-T318-DRF", 5, c1, "TEST_318 Zeta", d=-1, due=-1, status="draft"),
        "bos": inv("INV-T318-BOS", 8, c2, long_name, d=-7, due=10, billOfSupply=True, cgstAmount=0, sgstAmount=0, total=8000),
        "cn": inv("INV-T318-CN", 20, c2, long_name, d=-5, due=10),
    }.items():
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out[key] = rr.json().get("id")
        print(key, rr.status_code, out[key])
    print("pay paid", s.post(f"{BASE}/api/payments", json={"customerId": c1, "date": D(0), "amount": 5250, "invoiceId": out["paid"], "note": "TEST_318", "adminId": A}).status_code)
    cn = s.post(f"{BASE}/api/credit_notes", json={"adminId": A, "date": D(0), "invoiceId": out["cn"], "invoiceNumber": "INV-T318-CN",
                                                  "customerId": c2, "billToName": long_name, "reason": "discount", "items": [],
                                                  "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050})
    print("cn", cn.status_code, cn.text[:200])
    json.dump({"inv": out, "cust": [c1, c2], "cns": [cn.json().get("id")] if cn.ok else []}, open(STATE, "w"))
