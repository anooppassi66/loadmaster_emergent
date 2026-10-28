# Iteration 137 helper: create/list/cleanup TEST_ customers + trips for GST-DC UI checks (Sandeep / super admin scope)
import sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
if cmd == "create":
    ng = requests.post(B + "/api/customers", headers=H, json={"name": "TEST_UI_NonGST", "gstin": ""}).json()
    g = requests.post(B + "/api/customers", headers=H, json={"name": "TEST_UI_GST", "gstin": "36ABCDE1234F1Z5", "customerType": "gst"}).json()
    mats = requests.get(B + "/api/materials", headers=H).json()
    mat = next((m for m in mats if not m.get("adminId")), mats[0])
    # OLD-style trip for the GST customer (no gstTrip flag) with a DC
    old = requests.post(B + "/api/trips", headers=H, json={"customerId": g["id"], "materialId": mat["id"],
        "date": "2026-01-10T12:00:00.000Z", "dcNo": "88801", "quantity": 1, "rate": 100, "amount": 100,
        "status": "published"}).json()
    requests.patch(B + f"/api/trips/{old['id']}", headers=H, json={"gstTrip": None})
    print(json.dumps({"ng": ng["id"], "g": g["id"], "old": old["id"], "oldDc": old.get("dcNo"), "mat": mat["id"]}))
elif cmd == "list":
    for t in requests.get(B + "/api/trips", headers=H).json():
        if (t.get("customerName") or "").startswith("TEST_UI") or t.get("customerId") in sys.argv[2:]:
            print(t["id"], t.get("customerId"), repr(t.get("dcNo")), t.get("gstTrip"), t.get("status"), t.get("deleted"))
elif cmd == "cleanup":
    ids = sys.argv[2:]
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in ids and not t.get("deleted"):
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
