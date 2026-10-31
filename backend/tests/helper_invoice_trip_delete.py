# Helper: create TEST trip for Twins Canduer (Task admin) / check trip+invoice state via API
import os, sys, json, time, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
CUST = "mvw3w5u6-lr6v9h2"
tok = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
token = tok.get("token") or tok.get("sessionToken") or (tok.get("session") or {}).get("token")
H = {"Authorization": f"Bearer {token}"}
cmd = sys.argv[1]
if cmd == "create":
    tid = "TEST_trip_" + str(int(time.time()))
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    body = {"id": tid, "adminId": "mvrlsc83-iyunfoj", "customerId": CUST, "customerName": "Twins Canduer",
            "materialId": "mvrmgm2n-o9jgr9q", "materialName": "Robo Sand", "quantity": 10, "rate": 100,
            "amount": 1000, "date": now, "createdAt": now, "billType": "gst", "gstTrip": True,
            "status": "completed", "invoicedInInvoiceId": None, "dcNo": "T1"}
    r = requests.post(f"{BASE}/api/trips", json=body, headers=H)
    print(r.status_code, tid)
elif cmd == "direct":
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    sfx = str(int(time.time()))
    for kind in ("invoice", "quotation"):
        qid = f"TEST_{kind}_{sfx}"
        body = {"id": qid, "adminId": "mvrlsc83-iyunfoj", "number": f"TEST-{kind[:3].upper()}-{sfx[-4:]}",
                "documentType": kind, "date": now[:10], "dueDate": now[:10], "billToName": "Twins Canduer",
                "billToGstin": "36CBWPA2030B1Z6", "customerId": CUST, "status": "sent",
                "items": [{"id": "i1", "name": "Robo Sand", "hsn": "25051011", "qty": 1, "rate": 500, "cgstPct": 2.5, "sgstPct": 2.5}],
                "subTotal": 500, "cgstAmount": 12.5, "sgstAmount": 12.5, "total": 525, "createdAt": now, "updatedAt": now}
        r = requests.post(f"{BASE}/api/quotes", json=body, headers=H)
        print(kind, r.status_code, qid)
elif cmd == "state":
    s = requests.get(f"{BASE}/api/sync", headers=H).json()
    for t in s["trips"]:
        if t.get("customerId") == CUST:
            print("TRIP", t["id"], "deleted=", t.get("deleted"), "inv=", t.get("invoicedInInvoiceId"))
    for q in s.get("quotes", []):
        if q.get("customerId") == CUST:
            print("QUOTE", q["id"], q.get("number"), q.get("documentType"), "deleted=", q.get("deleted"), "status=", q.get("status"))
