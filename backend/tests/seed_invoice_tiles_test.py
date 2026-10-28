# Seed/cleanup TEST_ invoices for InvoiceMetaTiles (GSTIN tile) + BOS + void card UI checks
import os, sys, re, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
src = open("/app/backend/server.py").read()
m = re.search(r'@api\.post\("([^"]+)"[^\n]*\)\s*\nasync def signin', src)
s = requests.Session()
r = s.post(f"{BASE}/api{m.group(1)}", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
s.headers["Authorization"] = f"Bearer {tok}"
if sys.argv[1] == "seed":
    out = []
    for body in [
        {"number": "INV-TEST97", "documentType": "invoice", "status": "sent", "date": "2026-10-28", "billToName": "TEST_Gst Customer Very Long Name Pvt Ltd",
         "billToGstin": "29ABCDE1234F1Z5", "items": [{"name": "Sand", "qty": 100, "rate": 1254}, {"name": "Gravel", "qty": 1, "rate": 1}, {"name": "M-Sand", "qty": 1, "rate": 1}],
         "subTotal": 125400, "total": 148750.5},
        {"number": "INV-TEST98", "documentType": "invoice", "status": "paid", "date": "2026-10-28", "billToName": "TEST_NoGst Customer",
         "items": [{"name": "Sand", "qty": 1, "rate": 500}], "subTotal": 500, "total": 525},
        {"number": "INV-TEST99", "documentType": "invoice", "billOfSupply": True, "status": "sent", "date": "2026-10-28",
         "billToName": "TEST_Bos Customer", "items": [{"name": "Gravel", "qty": 100, "rate": 1254}], "subTotal": 125400, "total": 125400},
    ]:
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out.append((body["number"], rr.status_code, rr.json().get("id")))
    print(out)
else:
    for it in s.get(f"{BASE}/api/quotes").json():
        if str(it.get("billToName", "")).startswith("TEST_"):
            print("delete", it["id"], s.delete(f"{BASE}/api/quotes/{it['id']}").status_code)
