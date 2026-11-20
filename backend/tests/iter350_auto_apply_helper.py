# Iter 350 helper: setup/cleanup TEST data for Add Payment "Oldest first" auto-apply preview (Ravi admin)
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
    cid = f"test-aa-{ts % 10**9}"
    c = requests.post(f"{B}/api/customers", headers=A, json={
        "id": cid, "adminId": adm, "name": "TEST_AutoApply", "phone": "9" + str(int(time.time()))[-9:],
        "gstType": "gst", "gstin": "36ABCDE1234F1Z5", "creditDays": 15, "openingBalance": 1000})
    print("cust", c.status_code, c.text[:150])
    mats = requests.get(f"{B}/api/materials", headers=A).json()
    mat = mats[0]
    tid = f"trip-testaa{ts % 10**7}"
    t = requests.post(f"{B}/api/trips", headers=A, json={
        "id": tid, "adminId": adm, "customerId": cid, "customerName": "TEST_AutoApply", "date": "2026-11-12",
        "dcNo": f"T{ts % 10**5}", "materialId": mat["id"], "materialName": mat.get("name"), "quantity": 10,
        "rate": 300, "amount": 3000, "status": "published", "gstTrip": True,
        "createdAt": "2026-11-12T09:00:00.000Z"})
    print("trip", t.status_code, t.text[:200])
    iids = []
    for i, (num, d, sub, half, tot) in enumerate((
            ("INV-905", "2026-11-14", 4761.90, 119.05, 5000),
            ("INV-906", "2026-11-19", 2390, 59.75, 2509.50))):
        iid = f"inv-testaa{ts % 10**7}{i}"
        q = {"id": iid, "adminId": adm, "number": num, "documentType": "invoice", "billOfSupply": False,
             "date": d, "dueDate": "2026-12-05", "billToName": "TEST_AutoApply",
             "billToGstin": "36ABCDE1234F1Z5", "placeOfSupply": "Telangana (36)", "customerId": cid,
             "items": [{"name": "TEST item", "description": "TEST item", "qty": 1, "rate": sub, "cgstPct": 2.5, "sgstPct": 2.5}],
             "subTotal": sub, "cgstAmount": half, "sgstAmount": half, "total": tot, "status": "sent",
             "createdAt": f"{d}T10:00:00.000Z"}
        r = requests.post(f"{B}/api/quotes", headers=A, json=q)
        print("quote", num, r.status_code, r.text[:120])
        iids.append(iid)
    print(json.dumps({"cid": cid, "tid": tid, "iids": iids}))
elif cmd == "settings":
    s = requests.get(f"{B}/api/business-settings", headers=A).json()
    print({k: s.get(k) for k in ("invoiceCounter", "bosCounter")})
    print("next-serial", requests.get(f"{B}/api/payments/next-serial", headers=A).text[:200])
    print("next-dc", requests.get(f"{B}/api/trips/next-dc", headers=A).text[:200])
elif cmd == "payments":
    cid = sys.argv[2]
    ps = requests.get(f"{B}/api/payments", headers=A).json()
    ps = ps if isinstance(ps, list) else ps.get("payments", ps.get("items", []))
    for p in ps:
        if p.get("customerId") == cid:
            print(json.dumps({k: p.get(k) for k in ("id", "amount", "invoiceId", "receiptNo", "method", "date")}))
elif cmd == "cleanup":
    cid, tid = sys.argv[2], sys.argv[3]
    iids = sys.argv[4].split(",")
    pids = sys.argv[5].split(",") if len(sys.argv) > 5 and sys.argv[5] else []
    for pid in pids:
        print("pay", pid, requests.delete(f"{B}/api/payments/{pid}", headers=A).status_code)
    for iid in iids:
        print("quote", iid, requests.delete(f"{B}/api/quotes/{iid}", headers=A).status_code)
    print("trip", tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
    print("cust", cid, requests.delete(f"{B}/api/customers/{cid}", headers=A).status_code)
