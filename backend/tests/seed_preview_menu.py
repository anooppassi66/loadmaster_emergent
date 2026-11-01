# Seed (iteration 203): TEST_ invoices in every status (draft/sent-unpaid/partial/paid/void) + a quote + TEST_AP37 GST customer.
# Usage: python seed_preview_menu.py         -> seed
#        python seed_preview_menu.py cleanup <isoSince>  -> delete TEST_ data + quotes created since <isoSince> for Task's real customers
import sys, time, requests
BASE = open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"}).json()
tok = tok.get("token") or tok.get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
ADMIN = "mvrlsc83-iyunfoj"
now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
day = time.strftime("%Y-%m-%d", time.gmtime())

if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    since = sys.argv[2] if len(sys.argv) > 2 else "9999"
    cs = requests.get(f"{BASE}/api/customers", headers=H).json()
    test_ids = {c["id"] for c in cs if c.get("name", "").startswith("TEST_")}
    for q in requests.get(f"{BASE}/api/quotes", headers=H).json():
        if q.get("customerId") in test_ids or q["id"].startswith("test-pv-") or (q.get("createdAt", "") >= since) \
                or (q.get("billToName") or "").startswith("TEST_"):
            print("del quote", q.get("number"), requests.delete(f"{BASE}/api/quotes/{q['id']}", headers=H).status_code)
    for p in requests.get(f"{BASE}/api/payments", headers=H).json():
        if p.get("customerId") in test_ids:
            print("del pay", requests.delete(f"{BASE}/api/payments/{p['id']}", headers=H).status_code)
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("customerId") in test_ids:
            print("del trip", requests.delete(f"{BASE}/api/trips/{t['id']}", headers=H).status_code)
    for cid in test_ids:
        print("del cust", requests.delete(f"{BASE}/api/customers/{cid}", headers=H).status_code)
    sys.exit(0)


def cust(name, gstin):
    r = requests.post(f"{BASE}/api/customers", headers=H, json={
        "adminId": ADMIN, "name": name, "customerType": "gst", "gstin": gstin, "address": "Test Addr",
        "phone": "9000011" + str(abs(hash(name)) % 1000).zfill(3), "openingBalance": 0, "createdAt": now})
    print("cust", name, r.status_code)
    return r.json()["id"]


def inv(qid, num, cid, cname, gstin, status, amt, doc="invoice", **extra):
    gst = round(amt * 0.05, 2)
    body = {"id": qid, "adminId": ADMIN, "documentType": doc, "number": num, "status": status, "customerId": cid,
            "billToName": cname, "billToGstin": gstin, "billToAddress": "Test Addr", "date": day, "dueDate": day,
            "items": [{"id": qid + "-i", "name": "Robo Sand", "hsn": "2505", "qty": 1, "rate": amt, "cgstPct": 2.5, "sgstPct": 2.5}],
            "placeOfSupply": "Telangana (36)", "subTotal": amt, "cgstAmount": gst / 2, "sgstAmount": gst / 2, "igstAmount": 0,
            "total": amt + gst, "billOfSupply": False, "poNumber": "", "notes": "", "pendingTripIds": [],
            "createdAt": now, "updatedAt": now, **extra}
    r = requests.post(f"{BASE}/api/quotes", headers=H, json=body)
    print("quote", num, status, r.status_code, r.text[:120] if r.status_code >= 300 else "")


def pay(pid, cid, amount, invoice_id):
    r = requests.post(f"{BASE}/api/payments", headers=H, json={
        "id": pid, "adminId": ADMIN, "customerId": cid, "date": day, "amount": amount, "method": "cash",
        "invoiceId": invoice_id, "createdAt": now})
    print("pay", amount, r.status_code, r.text[:120] if r.status_code >= 300 else "")


c1 = cust("TEST_PV Unpaid", "36AAAAA1111A1Z1")
c2 = cust("TEST_PV Partial", "36BBBBB2222B1Z2")
c3 = cust("TEST_PV Paid", "36CCCCC3333C1Z3")
c4 = cust("TEST_AP37 Traders", "37ABCDE1234F1Z5")
inv("test-pv-draft", "INV-901", c1, "TEST_PV Unpaid", "36AAAAA1111A1Z1", "draft", 1000)
inv("test-pv-unpaid", "INV-902", c1, "TEST_PV Unpaid", "36AAAAA1111A1Z1", "sent", 2000)
inv("test-pv-partial", "INV-903", c2, "TEST_PV Partial", "36BBBBB2222B1Z2", "sent", 3000)
inv("test-pv-paid", "INV-904", c3, "TEST_PV Paid", "36CCCCC3333C1Z3", "sent", 4000)
inv("test-pv-void", "INV-905", c1, "TEST_PV Unpaid", "36AAAAA1111A1Z1", "sent", 5000,
    voided=True, voidReason="TEST void", voidedAt=now)
# POST ignores 'voided' — set it via PATCH
requests.patch(f"{BASE}/api/quotes/test-pv-void", headers=H, json={"voided": True, "voidReason": "TEST void", "voidedAt": now})
inv("test-pv-quote", "QT-901", c2, "TEST_PV Partial", "36BBBBB2222B1Z2", "draft", 6000, doc="quote")
pay("test-pv-pay-partial", c2, 1000, "test-pv-partial")
pay("test-pv-pay-paid", c3, 4200, "test-pv-paid")
print("CUSTS", c1, c2, c3, c4)
