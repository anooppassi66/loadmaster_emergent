# Seed/cleanup helper for iteration 132 — Draft invoice workflow (TEST_ GST customer + TEST_ invoices)
import os, sys, re, json, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
src = open("/app/backend/server.py").read()
m = re.search(r'@api\.post\("([^"]+)"[^\n]*\)\s*\nasync def signin', src)
s = requests.Session()
r = s.post(f"{BASE}/api{m.group(1)}", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
s.headers["Authorization"] = f"Bearer {tok}"
cmd = sys.argv[1]
if cmd == "seed":
    rr = s.post(f"{BASE}/api/customers", json={"name": "TEST_Draft Cust", "gstin": "36ABCDE1234F1Z5", "customerType": "gst", "phone": "9000099991"})
    print(rr.status_code, rr.json().get("id"))
elif cmd == "list":
    for it in s.get(f"{BASE}/api/quotes").json():
        if str(it.get("billToName", "")).startswith("TEST_"):
            print(json.dumps({k: it.get(k) for k in ("id", "number", "status", "documentType", "customerId", "total", "voided")}))
else:
    for it in s.get(f"{BASE}/api/quotes").json():
        if str(it.get("billToName", "")).startswith("TEST_"):
            print("delete quote", it["id"], s.delete(f"{BASE}/api/quotes/{it['id']}").status_code)
    for c in s.get(f"{BASE}/api/customers").json():
        if str(c.get("name", "")).startswith("TEST_"):
            print("delete cust", c["id"], s.delete(f"{BASE}/api/customers/{c['id']}").status_code)
