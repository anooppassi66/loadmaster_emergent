# Inspect GST customer (Raky) / Non-GST (Twins) data for Ravi — used by iteration_304 UI checks
import os, sys, requests, json
B = "https://customer-trips.preview.emergentagent.com"
s = requests.Session()
r = s.post(f"{B}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
tok = r.get("token") or r.get("sessionToken")
s.headers["Authorization"] = f"Bearer {tok}"
custs = s.get(f"{B}/api/customers").json()
names = sys.argv[1:] or ["Raky", "Twins"]
quotes = s.get(f"{B}/api/quotes").json()
trips = s.get(f"{B}/api/trips").json()
pays = s.get(f"{B}/api/payments").json()
for c in custs:
    if any(n.lower() in (c.get("name") or "").lower() for n in names):
        print("CUST", c["id"], c["name"], {k: c.get(k) for k in ("gstin", "gstNumber", "customerType", "taxTreatment", "isGst", "creditDays", "openingBalance", "advancePayment")})
        inv = [q for q in quotes if q.get("customerId") == c["id"] and q.get("type") == "invoice"]
        for q in inv:
            print("  INV", q["id"], q.get("number"), q.get("total"), "draft" if q.get("draft") else "", "void" if q.get("voided") else "", "sent=" + str(q.get("sent") or q.get("status")), "bos" if q.get("billOfSupply") else "", q.get("date"), q.get("dueDate"), "manualPaid" if q.get("manualPaid") else "")
        ct = [t for t in trips if t.get("customerId") == c["id"]]
        un = [t for t in ct if not t.get("invoicedInInvoiceId") and (t.get("status") or "published") in ("published", "completed")]
        print("  trips", len(ct), "uninvoiced-completed", len(un), "sum", sum(float(t.get("amount") or 0) for t in un))
        cp = [p for p in pays if p.get("customerId") == c["id"]]
        print("  payments", len(cp), [(p.get("amount"), p.get("invoiceId")) for p in cp])
