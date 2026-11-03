# Iteration 243 helper: list customers with live invoices + credit-note status (Task tenant), read-only
import json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
custs = {c["id"]: c.get("name") for c in requests.get(B + "/api/customers", headers=H).json()}
qs = requests.get(B + "/api/quotes", headers=H).json()
r = requests.get(B + "/api/credit-notes", headers=H)
cns = r.json() if r.status_code == 200 else []
print("credit-notes status", r.status_code, len(cns) if isinstance(cns, list) else cns)
cn_inv = {}
for c in (cns if isinstance(cns, list) else []):
    if not c.get("cancelled") and not c.get("voided"):
        cn_inv.setdefault(c.get("invoiceId"), []).append(c.get("number"))
by = {}
for q in qs:
    if q.get("documentType") == "invoice" and not q.get("voided") and q.get("customerId") in custs:
        by.setdefault(q["customerId"], []).append((q["id"], q.get("number"), q.get("status"), q.get("total"), cn_inv.get(q["id"]), (q.get("ewb") or {}).get("status"), q.get("date", "")[:10]))
for cid, lst in sorted(by.items(), key=lambda x: -len(x[1]))[:12]:
    print(cid, custs[cid], len(lst))
    for x in lst[:8]:
        print("   ", x)
print("CN invoices:", json.dumps(cn_inv)[:800])
