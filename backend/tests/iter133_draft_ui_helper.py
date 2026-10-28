# Seed/cleanup helper for iteration 133 — Invoices list draft UI (banner, menus, pre-send validation)
import os, sys, re, json, requests
from datetime import date
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
src = open("/app/backend/server.py").read()
m = re.search(r'@api\.post\("([^"]+)"[^\n]*\)\s*\nasync def signin', src)
s = requests.Session()
r = s.post(f"{BASE}/api{m.group(1)}", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
s.headers["Authorization"] = f"Bearer {tok}"
cmd = sys.argv[1]
TODAY = date.today().isoformat()


def inv(num, status, cust, qty, rate, **extra):
    sub = qty * rate
    tax = round(sub * 0.09, 2)
    body = {"number": num, "documentType": "invoice", "status": status, "date": TODAY,
            "customerId": cust["id"], "billToName": cust["name"], "billToGstin": cust.get("gstin", ""),
            "items": [{"name": "TEST_Sand", "hsn": "2505", "qty": qty, "rate": rate, "cgstPct": 9, "sgstPct": 9}],
            "subTotal": sub, "cgstAmount": tax, "sgstAmount": tax, "total": round(sub + 2 * tax, 2)}
    body.update(extra)
    rr = s.post(f"{BASE}/api/quotes", json=body)
    print(num, status, rr.status_code, rr.json().get("id"))


if cmd == "seed":
    rr = s.post(f"{BASE}/api/customers", json={"name": "TEST_Draft Cust", "gstin": "36ABCDE1234F1Z5", "customerType": "gst", "phone": "9000099991"})
    cust = rr.json(); print("cust", rr.status_code, cust.get("id"))
    inv("INV-TEST301", "draft", cust, 10, 100)        # complete draft
    inv("INV-TEST302", "draft", cust, 0, 100)         # incomplete draft (qty 0)
    inv("INV-TEST303", "sent", cust, 5, 200)          # sent/unpaid
elif cmd == "seedquote":
    rr = s.post(f"{BASE}/api/quotes", json={"number": "QT-TEST301", "documentType": "quote", "status": "draft", "date": TODAY,
                "billToName": "TEST_Quote Cust", "items": [{"name": "TEST_Sand", "qty": 1, "rate": 100, "cgstPct": 9, "sgstPct": 9}],
                "subTotal": 100, "cgstAmount": 9, "sgstAmount": 9, "total": 118})
    print("quote", rr.status_code, rr.json().get("id"))
elif cmd == "list":
    for it in s.get(f"{BASE}/api/quotes").json():
        print(json.dumps({k: it.get(k) for k in ("id", "number", "status", "documentType", "billToName", "customerId", "total", "voided")}))
elif cmd == "getgstin":
    print(repr(s.get(f"{BASE}/api/business-settings").json().get("gstin")), s.get(f"{BASE}/api/business-settings").json().get("gstRegistered"))
elif cmd == "setgstin":  # temporarily blank/restore business GSTIN
    print(s.patch(f"{BASE}/api/business-settings", json={"gstin": sys.argv[2] if len(sys.argv) > 2 else ""}).json().get("gstin"))
else:
    for it in s.get(f"{BASE}/api/quotes").json():
        if str(it.get("billToName", "")).startswith("TEST_") or "TEST" in str(it.get("number", "")):
            print("delete quote", it["id"], s.delete(f"{BASE}/api/quotes/{it['id']}").status_code)
    for c in s.get(f"{BASE}/api/customers").json():
        if str(c.get("name", "")).startswith("TEST_"):
            print("delete cust", c["id"], s.delete(f"{BASE}/api/customers/{c['id']}").status_code)
