# P&L direct-invoice expected values calculator (Ravi tenant) — DB ground truth for UI verification
import os
from collections import defaultdict
from datetime import datetime, timezone
from pymongo import MongoClient

ADMIN = "mvrlsc83-iyunfoj"
db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]

trips = list(db.trips.find({"adminId": ADMIN}, {"_id": 0}))
linked = {t.get("invoicedInInvoiceId") for t in trips if t.get("invoicedInInvoiceId")}
quotes = list(db.quotes.find({"adminId": ADMIN}, {"_id": 0}))
print("Total trips:", len(trips), "linked invoice ids:", linked)
print("\nInvoices:")
direct = []
for q in quotes:
    if q.get("documentType") != "invoice" or q.get("deleted"):
        continue
    flag = []
    if q.get("voided"):
        flag.append("VOID")
    if q.get("status") == "draft":
        flag.append("DRAFT")
    if q["id"] in linked:
        flag.append("TRIP-LINKED")
    print(f"  {q.get('number')} id={q['id']} date={q.get('date')} sub={q.get('subTotal')} tot={q.get('total')} cust={q.get('customerId')} items={len(q.get('items') or [])} status={q.get('status')} {flag}")
    if not flag:
        direct.append(q)

custs = {c["id"]: c.get("name") for c in db.customers.find({"adminId": ADMIN}, {"_id": 0, "id": 1, "name": 1})}
print("\nCustomers:", custs)

pub = [t for t in trips if t.get("status") in ("published", "completed")]
statuses = defaultdict(int)
for t in trips:
    statuses[t.get("status")] += 1
print("Trip statuses:", dict(statuses))

def ist_day(iso):
    # Browser in playwright is UTC by default; store uses local tz (toDayKey)
    d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    if d.tzinfo is None:
        return d.date().isoformat()
    return d.astimezone(timezone.utc).date().isoformat()

day = defaultdict(lambda: {"rev": 0.0, "cogs": 0.0, "loads": 0, "trip_rev": 0.0, "inv_rev": 0.0})
for t in pub:
    k = ist_day(t["date"])
    amt = float(t.get("amount") or 0)
    day[k]["rev"] += amt
    day[k]["trip_rev"] += amt
    if t.get("purchaseQuantity") is not None and t.get("purchaseRate") is not None:
        day[k]["cogs"] += float(t["purchaseQuantity"]) * float(t["purchaseRate"])
    elif t.get("costPerUnit") and t.get("quantity"):
        day[k]["cogs"] += float(t["costPerUnit"]) * float(t["quantity"])
    day[k]["loads"] += 1
for q in direct:
    k = q["date"][:10]
    s = float(q.get("subTotal") or 0)
    day[k]["rev"] += s
    day[k]["inv_rev"] += s
    day[k]["loads"] += len(q.get("items") or [])

print("\nPer-day (UTC browser keys) expected:")
for k in sorted(day):
    if k >= "2026-10-01":
        print(" ", k, {kk: round(v, 2) for kk, v in day[k].items()})

print("\nPublished trips on 2026-10-28 (UTC key):")
for t in pub:
    if ist_day(t["date"]) == "2026-10-28":
        print(f"  {t['id']} date={t['date']} amt={t.get('amount')} cust={custs.get(t.get('customerId'))} inv={t.get('invoicedInInvoiceId')} mat={t.get('materialId')} veh={t.get('vehicleId')} drv={t.get('driverId')}")

exp = defaultdict(float)
for e in db.expenses.find({"adminId": ADMIN}, {"_id": 0}):
    exp[ist_day(e["date"]) if "T" in e["date"] else e["date"][:10]] += float(e.get("amount") or 0)
for b in db.driver_bhattas.find({"adminId": ADMIN}, {"_id": 0}):
    exp[b["date"][:10]] += float(b.get("amount") or 0)
print("\nExpenses by day (Oct 2026):", {k: v for k, v in sorted(exp.items()) if k >= "2026-10-01"})

# Customer Ramya
ramya = [cid for cid, n in custs.items() if n and "ramya" in n.lower()]
print("\nRamya ids:", ramya)
for cid in ramya:
    tr = sum(float(t.get("amount") or 0) for t in pub if t.get("customerId") == cid)
    iv = [(q.get("number"), q.get("subTotal"), q["date"]) for q in direct if q.get("customerId") == cid]
    print("  trips rev(all time):", tr, "direct invoices:", iv)
