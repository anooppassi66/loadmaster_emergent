# Iter 348 helper: setup/cleanup TEST data for Invoice Summary sheet PAYMENTS date fix (Ravi admin)
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login("9666505054", "2288")
adm = au.get("adminId") or au["id"]
cmd = sys.argv[1]
if cmd == "setup":
    ts = int(time.time() * 1000)
    cid = f"test-is-{ts % 10**9}"
    c = requests.post(f"{B}/api/customers", headers=A, json={
        "id": cid, "adminId": adm, "name": "TEST_InvSummary", "phone": "9" + str(int(time.time()))[-9:],
        "gstType": "gst", "gstin": "36ABCDE1234F1Z5", "creditDays": 15})
    print("cust", c.status_code)
    iid = f"inv-test{ts % 10**8}"
    q = {"id": iid, "adminId": adm, "number": 991, "documentType": "invoice", "billOfSupply": False,
         "date": "2026-11-20", "dueDate": "2026-12-05", "billToName": "TEST_InvSummary",
         "billToGstin": "36ABCDE1234F1Z5", "placeOfSupply": "Telangana (36)", "customerId": cid,
         "items": [{"description": "TEST item", "qty": 10, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "subTotal": 10000, "cgstAmount": 250, "sgstAmount": 250, "total": 10500, "status": "sent",
         "createdAt": "2026-11-20T10:00:00.000Z"}
    r = requests.post(f"{B}/api/quotes", headers=A, json=q)
    print("quote", r.status_code, r.text[:200])
    pids = []
    # p1: full ISO timestamp date (the bug case); p2: plain YYYY-MM-DD
    for d, amt, m, ca in (("2026-11-19T18:30:00.000Z", 3000, "Google Pay", "2026-11-20T13:00:00.000Z"),
                          ("2026-11-21", 2000, "Cash", "2026-11-21T04:15:00.000Z")):
        p = requests.post(f"{B}/api/payments", headers=A, json={
            "adminId": adm, "customerId": cid, "date": d, "amount": amt, "method": m,
            "note": "TEST_InvSummary pay", "invoiceId": iid, "createdAt": ca})
        print("pay", p.status_code, json.dumps({k: p.json().get(k) for k in ("id", "date", "createdAt", "method", "receiptNo")}))
        pids.append(p.json().get("id"))
    print(json.dumps({"cid": cid, "iid": iid, "pids": pids}))
elif cmd == "settings":
    s = requests.get(f"{B}/api/business-settings", headers=A).json()
    print({k: s.get(k) for k in ("invoiceCounter", "bosCounter")})
elif cmd == "cleanup":
    cid, iid, *pids = sys.argv[2:]
    for pid in pids:
        print("pay", pid, requests.delete(f"{B}/api/payments/{pid}", headers=A).status_code)
    print("quote", iid, requests.delete(f"{B}/api/quotes/{iid}", headers=A).status_code)
    print("cust", cid, requests.delete(f"{B}/api/customers/{cid}", headers=A).status_code)
