# Iteration 189 — seed TEST_ invoices for E-Way Bill UI checks (run with `cleanup` arg to delete)
import os, sys, time, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
A, C = "mvrlsc83-iyunfoj", "mvw3w5u6-lr6v9h2"
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})


def inv(num, qty, **kw):
    sub = qty * 1000
    d = {"number": num, "adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent",
         "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": C,
         "billToName": "Twins Canduer", "billToGstin": "36CBWPA2030B1Z6", "billToAddress": "Plot 5, Miyapur, Hyderabad 500049",
         "placeOfSupply": "Telangana (36)",
         "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": qty, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "subTotal": sub, "cgstAmount": sub * 0.025, "sgstAmount": sub * 0.025, "igstAmount": 0, "total": sub * 1.05}
    d.update(kw)
    return d


if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-TESTEWB") or any(str(i.get("name", "")).startswith("TEST_") for i in (q.get("items") or [])):
            print("delete", q["number"], s.delete(f"{BASE}/api/quotes/{q['id']}").status_code)
    sys.exit()

out = {}
for key, body in {
    "big": inv("INV-TESTEWB-BIG", 60),
    "small": inv("INV-TESTEWB-SMALL", 40),
    "draft": inv("INV-TESTEWB-DRAFT", 60, status="draft"),
    "bos": inv("INV-TESTEWB-BOS", 60, billOfSupply=True, cgstAmount=0, sgstAmount=0, total=60000),
    "void": inv("INV-TESTEWB-VOID", 60, voided=True),
}.items():
    rr = s.post(f"{BASE}/api/quotes", json=body)
    out[key] = rr.json().get("id")
    print(key, rr.status_code, out[key])
json.dump(out, open("/tmp/ewb_ids.json", "w"))
