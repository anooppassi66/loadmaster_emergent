# Iteration 222 helper (reuses iter143): TEST_ customer + 2 published trips under Task tenant for Convert→Draft/Sent invoice checks
import sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
if cmd == "create":
    name = sys.argv[2] if len(sys.argv) > 2 else "TEST_Conv Cust"
    c = requests.post(B + "/api/customers", headers=H, json={"name": name, "gstin": "36ABCDE1234F1Z5", "customerType": "gst", "phone": "9000099981", "adminId": j["id"]}).json()
    mats = requests.get(B + "/api/materials", headers=H).json()
    mat = mats[0]
    ids = []
    for dc, q, r in (("77701", 2, 1000), ("77702", 3, 1000)):
        t = requests.post(B + "/api/trips", headers=H, json={"customerId": c["id"], "materialId": mat["id"],
            "date": "2026-01-12T12:00:00.000Z", "dcNo": dc, "quantity": q, "rate": r, "amount": q * r,
            "status": "published", "gstTrip": True, "adminId": c.get("adminId")}).json()
        ids.append(t["id"])
    print(json.dumps({"cust": c["id"], "trips": ids, "mat": mat.get("name")}))
elif cmd == "state":
    cid = sys.argv[2]
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") == cid and not t.get("deleted"):
            print("trip", t["id"], t.get("dcNo"), t.get("amount"), "inv=", t.get("invoicedInInvoiceId"), t.get("invoicedInInvoiceNumber"))
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if q.get("customerId") == cid:
            print("quote", q["id"], q.get("number"), q.get("status"), q.get("total"), "pending=", q.get("pendingTripIds"), "void=", q.get("voided"))
elif cmd == "cleanup":
    custs = [c for c in requests.get(B + "/api/customers", headers=H).json() if str(c.get("name", "")).startswith("TEST_Conv")]
    ids = {c["id"] for c in custs}
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if q.get("customerId") in ids:
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in ids and not t.get("deleted"):
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
elif cmd == "settings":
    s = requests.get(B + "/api/business-settings", headers=H).json()
    print(s.get("invoiceCounter"), s.get("gstRegistered"))
elif cmd == "setcounter":
    print(requests.patch(B + "/api/business-settings", headers=H, json={"invoiceCounter": int(sys.argv[2])}).json().get("invoiceCounter"))
elif cmd == "ramya":
    cid = "mvrmisuh-s4hskzg"
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("id") in ("tmvyymv61io8hjq", "tmvyyhl3ao662na"):
            print("trip", t["id"], t.get("amount"), "inv=", t.get("invoicedInInvoiceId"), t.get("invoicedInInvoiceNumber"), "deleted=", t.get("deleted"))
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if q.get("customerId") == cid and q.get("number") == "INV-082":
            print("quote", q["id"], q.get("number"), q.get("status"), q.get("total"), "pending=", q.get("pendingTripIds"), "void=", q.get("voided"))
