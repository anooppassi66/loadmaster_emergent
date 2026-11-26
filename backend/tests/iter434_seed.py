# Iteration 434: seed TEST_ customer with 3-item invoice, 1-item invoice and cheque payment (Ravi)
import requests, json, sys
BASE = "https://customer-trips.preview.emergentagent.com"
d = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d['sessionToken']}"}
ids = {}
AID = d["id"]
if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    ids = json.load(open("/tmp/iter434_ids.json"))
    for k, coll in [("pay", "payments"), ("inv3", "quotes"), ("inv1", "quotes")]:
        r = requests.delete(f"{BASE}/api/{coll}/{ids[k]}", headers=H); print("del", coll, r.status_code)
    r = requests.delete(f"{BASE}/api/customers/{ids['cus']}", headers=H); print("del customer", r.status_code, r.text[:200])
    raise SystemExit
c = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": AID, "name": "TEST_Iter434 Ledger", "phone": "9000043434", "customerType": "non_gst"})
print("cus", c.status_code, c.text[:200]); ids["cus"] = c.json()["id"]
def mk(num, items, total, created):
    r = requests.post(f"{BASE}/api/quotes", headers=H, json={
        "adminId": AID, "number": num, "documentType": "invoice", "status": "sent", "date": "2026-01-10",
        "customerId": ids["cus"], "billToName": "TEST_Iter434 Ledger", "items": items,
        "subTotal": total, "total": total, "createdAt": created})
    print("inv", num, r.status_code, r.text[:150]); return r.json()["id"]
ids["inv3"] = mk("INV-000913", [
    {"name": "20MM Aggregate", "qty": 10, "rate": 1000},
    {"name": "40MM Aggregate", "qty": 5, "rate": 1200},
    {"name": "M-Sand Very Long Material Name For Overflow", "qty": 2, "rate": 1500}], 19000, "2026-01-10T04:14:00.000Z")
ids["inv1"] = mk("INV-000914", [{"name": "Dust", "qty": 3, "rate": 500}], 1500, "2026-01-10T04:20:00.000Z")
p = requests.post(f"{BASE}/api/payments", headers=H, json={
    "adminId": AID, "customerId": ids["cus"], "date": "2026-01-10", "amount": 5000, "method": "Cheque",
    "note": "Cheque No 123456 · HDFC Bank", "receiptNo": "#944", "direction": "in", "createdAt": "2026-01-10T04:15:00.000Z"})
print("pay", p.status_code, p.text[:200]); ids["pay"] = p.json()["id"]
json.dump(ids, open("/tmp/iter434_ids.json", "w")); print(ids)
