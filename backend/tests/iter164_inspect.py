# Iteration 164 helper: list invoices + POD-photo counts of billed trips for an admin
import sys
import requests
from test_iteration_164_invoice_attachments import API

phone = sys.argv[1] if len(sys.argv) > 1 else "9666505054"
r = requests.post(f"{API}/signin", json={"phone": phone, "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
d = r.json()
H = {"Authorization": f"Bearer {d['sessionToken']}"}
qs = requests.get(f"{API}/quotes", headers=H, timeout=30).json()
ts = requests.get(f"{API}/trips", headers=H, timeout=30).json()
pods = {}
for t in ts:
    keys = [k for k in t if "pod" in k.lower() or "photo" in k.lower()]
    n = sum(1 for k in keys if t.get(k))
    if t.get("invoicedInInvoiceId") and n:
        pods.setdefault(t["invoicedInInvoiceId"], []).append((t.get("dcNo"), keys))
for q in qs:
    if q.get("documentType") != "invoice":
        continue
    print(q["id"], q.get("number"), q.get("status"), "void" if q.get("voided") else "", q.get("billToName"),
          "att", len(q.get("attachments") or []), "podTrips", len(pods.get(q["id"], [])), "pending", len(q.get("pendingTripIds") or []))
print("sample pod keys:", next(iter(pods.values()), None))
