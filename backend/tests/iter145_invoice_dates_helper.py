# Iteration 145 helper: TEST_ customers (creditDays 7 / 0) + seeded invoices (future/past dueDate) for PO/Invoice/Due Date checks
import sys, json, requests, datetime as dt
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
today = dt.date.today()
iso = lambda d: d.isoformat()


def seed_inv(cid, name, number, date, due, total=1050.0):
    body = {"number": number, "documentType": "invoice", "status": "sent", "date": date, "customerId": cid,
            "billToName": name, "billToGstin": "36ABCDE1234F1Z5", "placeOfSupply": "Telangana (36)",
            "items": [{"name": "TEST_Sand", "hsn": "2505", "qty": 1, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": total, "adminId": j["id"]}
    if due:
        body["dueDate"] = due
    r = requests.post(B + "/api/quotes", headers=H, json=body)
    return r.status_code, r.json().get("id") if r.ok else r.text


if cmd == "create":
    out = {}
    for nm, cd in (("TEST_Due Net7", 7), ("TEST_Due Zero", 0)):
        c = requests.post(B + "/api/customers", headers=H, json={"name": nm, "gstin": "36ABCDE1234F1Z5", "customerType": "gst",
                          "phone": "900009998" + str(cd), "creditDays": cd, "adminId": j["id"]}).json()
        out[nm] = {"id": c["id"], "creditDays": c.get("creditDays")}
    cz = out["TEST_Due Zero"]["id"]
    out["future"] = seed_inv(cz, "TEST_Due Zero", "TINV-F1", iso(today - dt.timedelta(days=1)), iso(today + dt.timedelta(days=5)))
    out["past"] = seed_inv(cz, "TEST_Due Zero", "TINV-P1", iso(today - dt.timedelta(days=10)), iso(today - dt.timedelta(days=3)))
    out["old"] = seed_inv(cz, "TEST_Due Zero", "TINV-O1", iso(today - dt.timedelta(days=4)), None)
    print(json.dumps(out))
elif cmd == "seed":
    cz = [c for c in requests.get(B + "/api/customers", headers=H).json() if c.get("name") == "TEST_Due Zero"][0]["id"]
    print("future", seed_inv(cz, "TEST_Due Zero", "TINV-F1", iso(today - dt.timedelta(days=1)), iso(today + dt.timedelta(days=5))))
    print("past", seed_inv(cz, "TEST_Due Zero", "TINV-P1", iso(today - dt.timedelta(days=10)), iso(today - dt.timedelta(days=3))))
    print("old", seed_inv(cz, "TEST_Due Zero", "TINV-O1", iso(today - dt.timedelta(days=4)), None))
elif cmd == "state":
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if str(q.get("billToName", "")).startswith("TEST_Due"):
            print(json.dumps({k: q.get(k) for k in ("id", "number", "documentType", "status", "date", "dueDate", "poNumber", "total")}))
elif cmd == "cleanup":
    custs = [c for c in requests.get(B + "/api/customers", headers=H).json() if str(c.get("name", "")).startswith("TEST_Due")]
    ids = {c["id"] for c in custs}
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if q.get("customerId") in ids or str(q.get("billToName", "")).startswith("TEST_Due"):
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
elif cmd == "settings":
    s = requests.get(B + "/api/business-settings", headers=H).json()
    print(s.get("invoiceCounter"), s.get("gstRegistered"))
elif cmd == "setcounter":
    print(requests.patch(B + "/api/business-settings", headers=H, json={"invoiceCounter": int(sys.argv[2])}).json().get("invoiceCounter"))
