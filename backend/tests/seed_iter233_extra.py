# Iteration 233 — extra seed (run after seed_iter231 + seed_iter232): patch VOID voided, twin same-name customer + INV-T231-TWIN, INV-T231-NOCUST without customerId. Cleanup via seed_iter231_invoice_rows.py cleanup.
import os, json, requests
from datetime import date

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
qs = {q["number"]: q for q in s.get(f"{BASE}/api/quotes").json() if str(q.get("number", "")).startswith("INV-T231")}
print("void patch", s.patch(f"{BASE}/api/quotes/{qs['INV-T231-VOID']['id']}", json={"voided": True}).status_code)
twin = s.post(f"{BASE}/api/customers", json={"name": "TEST_231 Zeta Cust", "creditDays": 0, "adminId": A}).json()["id"]
base = {"adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent", "date": date.today().isoformat(),
        "dueDate": date.today().isoformat(), "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 3, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
        "subTotal": 3000, "cgstAmount": 75, "sgstAmount": 75, "igstAmount": 0, "total": 3150}
t = s.post(f"{BASE}/api/quotes", json={**base, "number": "INV-T231-TWIN", "customerId": twin, "billToName": "TEST_231 Zeta Cust"}).json()["id"]
n = s.post(f"{BASE}/api/quotes", json={**base, "number": "INV-T231-NOCUST", "billToName": "TEST_231 Walkin"}).json()["id"]
out = json.load(open("/tmp/inv231_ids.json"))
out.update({"twin": t, "twinCust": twin, "nocust": n, "zetaCust": qs["INV-T231-OVERDUE"]["customerId"], "alphaCust": qs["INV-T231-PARTIAL"]["customerId"]})
json.dump(out, open("/tmp/inv231_ids.json", "w"))
print(json.dumps(out))
