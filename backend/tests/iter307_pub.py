# Iter 307: clone a Ravi trip as TEST_ PUBLISHED trip on a date (for customer-ledger day-divider test)
# usage: python iter307_pub.py <srcId> <dateISO>
import sys, requests
exec(open("/app/backend/tests/iter307_heading_helper.py").read().split("mode = sys.argv[1]")[0])
src = [t for t in requests.get(f"{BASE}/api/trips", headers=H).json() if t["id"] == sys.argv[1]][0]
body = {k: v for k, v in src.items() if k not in ("id", "createdAt", "updatedAt", "dcNo", "invoicedInInvoiceId")}
body.update({"status": "published", "siteLandmark": "TEST_HeadingLedger", "date": sys.argv[2]})
r = requests.post(f"{BASE}/api/trips", json=body, headers=H)
print(r.status_code, r.json().get("id"), r.json().get("status"), r.json().get("date"), r.json().get("dcNo"))
