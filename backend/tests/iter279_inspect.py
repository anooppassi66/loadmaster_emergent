# Iteration 279 — inspect Task's customers (GST vs non-GST) and quotes/invoices; optional delete by id. Args: show | delete <id>...
import os, sys, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})

if len(sys.argv) > 1 and sys.argv[1] == "delete":
    for i in sys.argv[2:]:
        print("delete", i, s.delete(f"{BASE}/api/quotes/{i}").status_code)
    sys.exit()

cs = s.get(f"{BASE}/api/customers").json()
print("customers:", len(cs))
for c in cs:
    print(" ", c["id"], repr(c.get("name")), "GSTIN=", c.get("gstin") or "-")
qs = s.get(f"{BASE}/api/quotes").json()
print("quotes/invoices:", len(qs))
for q in sorted(qs, key=lambda x: x.get("createdAt", ""))[-12:]:
    print(" ", q["id"], q.get("number"), q.get("docType"), q.get("status"), q.get("bos") or q.get("billOfSupply"),
          (q.get("billTo") or {}).get("name"), "total=", q.get("total"), "cgst=", q.get("cgst"), "igst=", q.get("igst"))
