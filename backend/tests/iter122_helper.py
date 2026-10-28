# Iteration 122 helper: create / cleanup TEST_ invoice + payment for Raky (Ravi tenant)
import sys, requests
def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')
B = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288"}).json()
H = {"Authorization": "Bearer " + j["sessionToken"]}
RID = j["user"]["id"] if "user" in j else j["id"]
RAKY = "mvrhkqbz-emnml7k"
cmd = sys.argv[1]
if cmd == "mk":
    q = {"id": "test122-inv", "adminId": RID, "billOfSupply": False, "billToName": "Raky", "billToGstin": "NVVVVVBBVBBBBBH",
         "customerId": RAKY, "date": "2026-10-28", "documentType": "invoice", "number": "INV-T122",
         "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 1, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "notes": "TEST_122 invoice", "placeOfSupply": "Telangana (36)", "cgstAmount": 25, "sgstAmount": 25,
         "subTotal": 1000, "total": 1050, "status": "sent", "createdAt": "2026-10-28T08:30:00.000Z"}
    print("quote", requests.post(B + "/api/quotes", json=q, headers=H).status_code)
    p = {"id": "test122-pay", "adminId": RID, "customerId": RAKY, "date": "2026-10-28T08:00:00.000Z", "amount": float(sys.argv[2]),
         "method": "Cash", "note": "TEST_122", "invoiceId": "test122-inv", "createdAt": "2026-10-28T08:31:00.000Z"}
    r = requests.post(B + "/api/payments", json=p, headers=H); print("pay", r.status_code, r.json().get("receiptNo"))
elif cmd == "pay":
    print(requests.patch(B + "/api/payments/test122-pay", json={"amount": float(sys.argv[2])}, headers=H).status_code)
elif cmd == "clean":
    for p in requests.get(B + "/api/payments", headers=H).json():
        if "TEST_" in str(p.get("note")) or p.get("customerId") == RAKY:
            print("del pay", p["id"], requests.delete(B + f"/api/payments/{p['id']}", headers=H).status_code)
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if "TEST_" in str(q.get("notes")) or "T122" in str(q.get("number")):
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for c in requests.get(B + "/api/customers", headers=H).json():
        if c["name"].startswith("TEST_"):
            print("del cust", c["id"], requests.delete(B + f"/api/customers/{c['id']}", headers=H).status_code)
elif cmd == "mktrip":
    src = requests.get(B + "/api/trips", headers=H).json()[0]
    body = {k: v for k, v in src.items() if k not in ("id", "_id", "createdAt", "updatedAt", "invoicedInInvoiceId", "invoicedInInvoiceNumber", "invoicedAt", "dcNo")}
    body.update({"id": "test122-trip", "customerId": RAKY, "customerName": "Raky", "amount": 3000, "date": "2026-10-27T18:30:00.000Z", "notes": "TEST_122"})
    r = requests.post(B + "/api/trips", json=body, headers=H); print(r.status_code, r.text[:200])
elif cmd == "deltrip":
    print(requests.delete(B + "/api/trips/test122-trip", headers=H).status_code)
