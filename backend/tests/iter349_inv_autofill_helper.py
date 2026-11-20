# Iter 349 helper: setup/cleanup TEST data for Add Payment invoice-chip amount auto-fill (Ravi admin)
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
    cid = f"test-af-{ts % 10**9}"
    c = requests.post(f"{B}/api/customers", headers=A, json={
        "id": cid, "adminId": adm, "name": "TEST_AutoFill", "phone": "9" + str(int(time.time()))[-9:],
        "gstType": "gst", "gstin": "36ABCDE1234F1Z5", "creditDays": 15})
    print("cust", c.status_code)
    iids = []
    # (number, date, subTotal, tax each half, total)
    for i, (num, d, sub, half, tot) in enumerate((
            ("INV-106", "2026-11-10", 6000, 150, 6300),
            ("INV-107", "2026-11-11", 33653.24, 841.33, 35335.90),
            ("INV-108", "2026-11-12", 2390, 59.75, 2509.50))):
        iid = f"inv-testaf{ts % 10**7}{i}"
        q = {"id": iid, "adminId": adm, "number": num, "documentType": "invoice", "billOfSupply": False,
             "date": d, "dueDate": "2026-12-05", "billToName": "TEST_AutoFill",
             "billToGstin": "36ABCDE1234F1Z5", "placeOfSupply": "Telangana (36)", "customerId": cid,
             "items": [{"name": "TEST item", "description": "TEST item", "qty": 1, "rate": sub, "cgstPct": 2.5, "sgstPct": 2.5}],
             "subTotal": sub, "cgstAmount": half, "sgstAmount": half, "total": tot, "status": "sent",
             "createdAt": f"{d}T10:00:00.000Z"}
        r = requests.post(f"{B}/api/quotes", headers=A, json=q)
        print("quote", num, r.status_code, r.text[:120])
        iids.append(iid)
    print(json.dumps({"cid": cid, "iids": iids}))
elif cmd == "settings":
    s = requests.get(f"{B}/api/business-settings", headers=A).json()
    print({k: s.get(k) for k in ("invoiceCounter", "bosCounter")})
    print("next-serial", requests.get(f"{B}/api/payments/next-serial", headers=A).text[:200])
elif cmd == "payments":
    cid = sys.argv[2]
    ps = requests.get(f"{B}/api/payments", headers=A).json()
    ps = ps if isinstance(ps, list) else ps.get("payments", ps.get("items", []))
    for p in ps:
        if p.get("customerId") == cid:
            print(json.dumps({k: p.get(k) for k in ("id", "amount", "invoiceId", "receiptNo", "method", "date")}))
elif cmd == "cleanup":
    cid = sys.argv[2]
    iids = sys.argv[3].split(",")
    pids = sys.argv[4].split(",") if len(sys.argv) > 4 and sys.argv[4] else []
    for pid in pids:
        print("pay", pid, requests.delete(f"{B}/api/payments/{pid}", headers=A).status_code)
    for iid in iids:
        print("quote", iid, requests.delete(f"{B}/api/quotes/{iid}", headers=A).status_code)
    print("cust", cid, requests.delete(f"{B}/api/customers/{cid}", headers=A).status_code)
