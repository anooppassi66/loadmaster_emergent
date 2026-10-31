# Iteration 179: seed / cleanup for quote.tsx collapsible sections UI tests (TEST_ data). Usage: python iter179_collapsible_seed.py seed|cleanup|show <id>
import sys, json, requests

BASE = ""
for line in open("/app/frontend/.env"):
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BASE = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE}/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
u = r.json()
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {u['sessionToken']}", "X-User-Id": u["id"]})
adm = u.get("adminId") or u["id"]

if sys.argv[1] == "seed":
    # Customer + material used for picker regression
    print("cust", s.post(f"{API}/customers", json={"id": "TEST_cust_col179", "name": "TEST_Col Customer", "phone": "9000001790",
                                                   "adminId": adm, "creditDays": 0}, timeout=20).status_code)
    print("mat", s.post(f"{API}/materials", json={"id": "TEST_mat_col179", "name": "TEST_Col Metal 20mm", "hsn": "2517",
                                                 "description": "20mm Col Metal", "adminId": adm}, timeout=20).status_code)
    items = [{"name": "River Sand", "hsn": "2505", "qty": 2, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}]
    sub = 2000
    qid = "TEST_inv_col179"
    s.delete(f"{API}/quotes/{qid}", timeout=20)
    rr = s.post(f"{API}/quotes", json={"id": qid, "adminId": adm, "number": "TEST-INV-179", "documentType": "invoice",
                                       "status": "draft", "date": "2026-01-15", "billToName": "TEST_Col Customer",
                                       "customerId": "TEST_cust_col179", "items": items,
                                       "subTotal": sub, "cgstAmount": sub * .025, "sgstAmount": sub * .025, "total": sub * 1.05}, timeout=20)
    print(qid, rr.status_code, rr.text[:200])
elif sys.argv[1] == "show":
    q = s.get(f"{API}/quotes/{sys.argv[2]}", timeout=20)
    print(q.status_code, q.text[:1500])
else:
    for q in s.get(f"{API}/quotes", params={"includeDraft": "true"}, timeout=20).json():
        if str(q.get("id", "")).startswith("TEST_") or str(q.get("billToName", "")).startswith("TEST_"):
            print("del quote", q["id"], q.get("number"), s.delete(f"{API}/quotes/{q['id']}", timeout=20).status_code)
    for m in s.get(f"{API}/materials", timeout=20).json():
        if str(m.get("id", "")).startswith("TEST_mat_col179"):
            print("del mat", m["id"], s.delete(f"{API}/materials/{m['id']}", timeout=20).status_code)
    for c in s.get(f"{API}/customers", timeout=20).json():
        if str(c.get("id", "")).startswith("TEST_cust_col179"):
            print("del cust", c["id"], s.delete(f"{API}/customers/{c['id']}", timeout=20).status_code)
