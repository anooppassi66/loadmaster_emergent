# Seed/cleanup TEST_ quote + bill-of-supply invoice for Invoices/Quotes card layout UI checks
import os, sys, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
path = [l for l in open("/app/backend/server.py") if "async def signin" in l]
s = requests.Session()
# find signin route
import re
src = open("/app/backend/server.py").read()
m = re.search(r'@api\.post\("([^"]+)"[^\n]*\)\s*\nasync def signin', src)
r = s.post(f"{BASE}/api{m.group(1)}", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
s.headers["Authorization"] = f"Bearer {tok}"
if sys.argv[1] == "seed":
    q = s.post(f"{BASE}/api/quotes", json={"number": "QT-TEST01", "documentType": "quote", "status": "draft", "date": "2026-10-28",
        "billToName": "TEST_Quote Customer", "items": [{"name": "Sand", "qty": 10, "rate": 1200}], "subTotal": 12000, "total": 12600})
    b = s.post(f"{BASE}/api/quotes", json={"number": "INV-TEST99", "documentType": "invoice", "billOfSupply": True, "status": "sent", "date": "2026-10-28",
        "billToName": "TEST_Bos Customer", "items": [{"name": "Gravel", "qty": 100, "rate": 1254}], "subTotal": 125400, "total": 125400})
    print(q.status_code, q.json().get("id"), b.status_code, b.json().get("id"))
else:
    for it in s.get(f"{BASE}/api/quotes").json():
        if str(it.get("billToName", "")).startswith("TEST_"):
            print("delete", it["id"], s.delete(f"{BASE}/api/quotes/{it['id']}").status_code)
