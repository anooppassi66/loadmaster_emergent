# Home summary cross-check (To Collect / GST Billed / BOS Sales / Received) from /api/sync data
import os, sys, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
tok = sys.argv[1]
d = requests.get(f"{BASE}/api/sync", headers={"Authorization": f"Bearer {tok}"}, timeout=60).json()
live = lambda r: not r.get("deleted") and not r.get("deletedAt")
cust = [c for c in d["customers"] if live(c)]
cid = {c["id"]: c for c in cust}
def is_gst(c):
    return c.get("customerType") == "gst" if c.get("customerType") is not None else bool((c.get("gstin") or "").strip())
trips = [t for t in d["trips"] if live(t)]
quotes = [q for q in d["quotes"] if live(q)]
pays = [p for p in d["payments"] if live(p)]
print("customers:", [(c["name"], c.get("customerType"), c.get("openingBalance"), c.get("advancePayment")) for c in cust])
print("trip statuses:", sorted({t.get("status") for t in trips}))
for t in trips:
    print("  trip", t["id"], cid.get(t.get("customerId"), {}).get("name"), t.get("status"), t.get("amount"), t.get("invoicedInInvoiceId"))
for q in quotes:
    print("  quote", q["id"], q.get("documentType"), q.get("status"), q.get("billOfSupply"), q.get("total"), cid.get(q.get("customerId"), {}).get("name"), q.get("number"))
for p in pays:
    print("  pay", p["id"], cid.get(p.get("customerId"), {}).get("name", "ORPHAN:" + str(p.get("customerId"))), p.get("amount"))
print("credit_notes:", len([c for c in d.get("credit_notes", []) if live(c)]))
