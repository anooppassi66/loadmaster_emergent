# Helper: create/check/cleanup TEST_ records (Task admin) for instant-delete UI tests
import os, sys, json, time, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
CUST = "mvw3w5u6-lr6v9h2"
ADMIN = "mvrlsc83-iyunfoj"
tok = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
token = tok.get("token") or tok.get("sessionToken") or (tok.get("session") or {}).get("token")
H = {"Authorization": f"Bearer {token}"}
cmd = sys.argv[1]
sfx = str(int(time.time()))
now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())


def trip(tid, status):
    return {"id": tid, "adminId": ADMIN, "customerId": CUST, "customerName": "Twins Canduer",
            "materialId": "mvrmgm2n-o9jgr9q", "materialName": "Robo Sand", "quantity": 7, "rate": 111,
            "amount": 777, "date": now, "createdAt": now, "updatedAt": now, "billType": "gst", "gstTrip": True,
            "status": status, "invoicedInInvoiceId": None, "dcNo": "TEST" + sfx[-4:], "vehicleNo": "TEST_" + sfx[-4:]}


if cmd == "create":
    ids = {}
    for name, st in (("draftA", "draft"), ("draftB", "draft"), ("done", "completed")):
        tid = f"TEST_trip_{name}_{sfx}"
        r = requests.post(f"{BASE}/api/trips", json=trip(tid, st), headers=H)
        ids[name] = tid
        print(name, r.status_code)
    qid = f"TEST_invoice_draft_{sfx}"
    body = {"id": qid, "adminId": ADMIN, "number": f"TEST-DRF-{sfx[-4:]}", "documentType": "invoice",
            "date": now[:10], "dueDate": now[:10], "billToName": "TEST_ Twins Canduer", "customerId": CUST,
            "status": "draft", "items": [{"id": "i1", "name": "Robo Sand", "hsn": "25051011", "qty": 1, "rate": 500,
                                          "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 500, "cgstAmount": 12.5, "sgstAmount": 12.5, "total": 525, "createdAt": now, "updatedAt": now}
    r = requests.post(f"{BASE}/api/quotes", json=body, headers=H)
    ids["invoice"] = qid
    print("invoice", r.status_code)
    print(json.dumps(ids))
elif cmd == "state":
    s = requests.get(f"{BASE}/api/sync", headers=H).json()
    for t in s["trips"]:
        if str(t.get("id", "")).startswith("TEST_trip_"):
            print("TRIP", t["id"], t.get("status"), "deleted=", t.get("deleted"))
    for q in s.get("quotes", []):
        if str(q.get("id", "")).startswith("TEST_invoice_draft_"):
            print("QUOTE", q["id"], q.get("number"), "deleted=", q.get("deleted"), "status=", q.get("status"))
elif cmd == "delete":
    for i in sys.argv[2:]:
        kind = "quotes" if i.startswith("TEST_invoice") else "trips"
        r = requests.delete(f"{BASE}/api/{kind}/{i}", headers=H)
        print("DEL", i, r.status_code)
