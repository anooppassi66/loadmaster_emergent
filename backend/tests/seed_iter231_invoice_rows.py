# Iteration 231 — seed TEST_ customer + INV-T231-* invoices (overdue/due/today/partial/paid/void/draft/BoS/long-name) under Ravi for Zoho-style Invoices list. Args: seed | cleanup | show
import os, sys, time, json, requests
from datetime import date, timedelta

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
today = date.today()
D = lambda n: (today + timedelta(days=n)).isoformat()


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
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith(("INV-T231", "QT-T231")):
            print("delete", q["number"], s.delete(f"{BASE}/api/quotes/{q['id']}").status_code)
    for p in s.get(f"{BASE}/api/payments").json():
        if str(p.get("note", "")).startswith("TEST_231"):
            print("delete pay", s.delete(f"{BASE}/api/payments/{p['id']}").status_code)
    for c in s.get(f"{BASE}/api/customers").json():
        if str(c.get("name", "")).startswith("TEST_231"):
            print("delete cust", c["name"], s.delete(f"{BASE}/api/customers/{c['id']}").status_code)
elif cmd == "show":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith(("INV-T231", "QT-T231")):
            print(q["number"], q["id"], q.get("status"), q.get("voided"), q.get("total"), q.get("date"), q.get("dueDate"))
else:
    c1 = s.post(f"{BASE}/api/customers", json={"name": "TEST_231 Zeta Cust", "creditDays": 0, "adminId": A}).json()["id"]
    long_name = "TEST_231 Sri Venkateswara Constructions and Infrastructure Developers Private Limited"
    c2 = s.post(f"{BASE}/api/customers", json={"name": long_name, "creditDays": 0, "adminId": A}).json()["id"]
    c3 = s.post(f"{BASE}/api/customers", json={"name": "TEST_231 Alpha Cust", "creditDays": 0, "adminId": A}).json()["id"]
    out = {}
    for key, body in {
        "overdue": inv("INV-T231-OVERDUE", 10, c1, "TEST_231 Zeta Cust", d=-20, due=-5),
        "duein": inv("INV-T231-DUEIN", 20, c1, "TEST_231 Zeta Cust", d=-1, due=3),
        "today": inv("INV-T231-TODAY", 30, c3, "TEST_231 Alpha Cust", d=-2, due=0),
        "partial": inv("INV-T231-PARTIAL", 40, c3, "TEST_231 Alpha Cust", d=-3, due=7),
        "paid": inv("INV-T231-PAID", 50, c3, "TEST_231 Alpha Cust", d=-4, due=5, status="paid"),
        "void": inv("INV-T231-VOID", 15, c1, "TEST_231 Zeta Cust", d=-6, due=2, voided=True),
        "draft": inv("INV-T231-DRAFT", 5, c1, "TEST_231 Zeta Cust", d=-30, due=-30, status="draft"),
        "bos": inv("INV-T231-BOS", 8, c2, long_name, d=-7, due=10, billOfSupply=True, cgstAmount=0, sgstAmount=0, total=8000),
        "long": inv("INV-T231-LONG", 999, c2, long_name, d=-8, due=10),
    }.items():
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out[key] = rr.json().get("id")
        print(key, rr.status_code, out[key])
    # payments linked to specific invoices
    print("pay partial", s.post(f"{BASE}/api/payments", json={"customerId": c3, "date": D(0), "amount": 10000, "invoiceId": out["partial"], "note": "TEST_231", "adminId": A}).status_code)
    print("pay paid", s.post(f"{BASE}/api/payments", json={"customerId": c3, "date": D(0), "amount": 52500, "invoiceId": out["paid"], "note": "TEST_231", "adminId": A}).status_code)
    json.dump(out, open("/tmp/inv231_ids.json", "w"))
