# Iteration 146 helper: TEST_ GST customer (creditDays 7) + uninvoiced trips for Convert-to-GST-Invoice dueDate checks
import sys, json, requests, datetime as dt
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
today = dt.date.today().isoformat()

if cmd == "create":
    c = requests.post(B + "/api/customers", headers=H, json={"name": "TEST_Conv Net7", "gstin": "36ABCDE1234F1Z5", "customerType": "gst",
                      "phone": "9000099977", "creditDays": 7, "adminId": j["id"]}).json()
    mats = requests.get(B + "/api/materials", headers=H).json()
    m = mats[0]
    out = {"customer": c["id"], "material": m.get("name"), "trips": []}
    for i in range(int(sys.argv[2]) if len(sys.argv) > 2 else 2):
        t = requests.post(B + "/api/trips", headers=H, json={"customerId": c["id"], "customerName": "TEST_Conv Net7", "date": today,
                          "materialId": m["id"], "materialName": m.get("name"), "quantity": 10, "rate": 100, "amount": 1000,
                          "status": "published", "gstTrip": True, "billType": "gst", "adminId": j["id"]})
        out["trips"].append([t.status_code, t.json().get("id") if t.ok else t.text])
    print(json.dumps(out))
elif cmd == "state":
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if str(q.get("billToName", "")).startswith("TEST_"):
            print(json.dumps({k: q.get(k) for k in ("id", "number", "documentType", "status", "date", "dueDate", "poNumber", "total")}))
elif cmd == "cleanup":
    custs = [c for c in requests.get(B + "/api/customers", headers=H).json() if str(c.get("name", "")).startswith("TEST_")]
    ids = {c["id"] for c in custs}
    for q in requests.get(B + "/api/quotes", headers=H).json():
        if q.get("customerId") in ids or str(q.get("billToName", "")).startswith("TEST_"):
            print("del quote", q["id"], requests.delete(B + f"/api/quotes/{q['id']}", headers=H).status_code)
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in ids:
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
elif cmd == "settings":
    s = requests.get(B + "/api/business-settings", headers=H).json()
    print(s.get("invoiceCounter"), s.get("gstRegistered"))
elif cmd == "setcounter":
    print(requests.patch(B + "/api/business-settings", headers=H, json={"invoiceCounter": int(sys.argv[2])}).json().get("invoiceCounter"))
