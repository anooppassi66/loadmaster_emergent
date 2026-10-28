# Iteration 137 helper: Ravi tenant TEST_ customers + "loading" trips for the End Trip (TripFlowSheets) UI check
import sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j['sessionToken']}"}
ADM = j["id"]
cmd = sys.argv[1]
if cmd == "create":
    ng = requests.post(B + "/api/customers", headers=H, json={"adminId": ADM, "name": "TEST_FLOW_NonGST", "gstin": ""}).json()
    g = requests.post(B + "/api/customers", headers=H, json={"adminId": ADM, "name": "TEST_FLOW_GST", "gstin": "36ABCDE1234F1Z5", "customerType": "gst"}).json()
    mats = [m for m in requests.get(B + "/api/materials", headers=H).json() if m.get("adminId") == ADM]
    out = {"ng": ng["id"], "g": g["id"]}
    for key, cid, gst in (("tg", g["id"], True), ("tng", ng["id"], False)):
        t = requests.post(B + "/api/trips", headers=H, json={"adminId": ADM, "customerId": cid, "materialId": mats[0]["id"],
            "date": "2026-10-28T12:00:00.000Z", "dcNo": "", "gstTrip": gst, "siteLandmark": "TEST_FLOW site",
            "status": "new", "quantity": 1, "rate": 100, "amount": 100}).json()
        r = requests.patch(B + f"/api/trips/{t['id']}", headers=H, json={"status": "loading",
            "deliveryLat": 17.385, "deliveryLng": 78.4867, "deliveryAddress": "TEST_FLOW Hyderabad"})
        out[key] = t["id"]
        out[key + "_status"] = r.json().get("status")
    print(json.dumps(out))
elif cmd == "list":
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in sys.argv[2:]:
            print(t["id"], t.get("customerId"), repr(t.get("dcNo")), t.get("gstTrip"), t.get("status"), t.get("deleted"))
    print("max DC:", max([int(t["dcNo"]) for t in requests.get(B + "/api/trips", headers=H).json() if str(t.get("dcNo") or "").isdigit() and t["customerId"] not in sys.argv[2:]] or [0]))
elif cmd == "cleanup":
    ids = sys.argv[2:]
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in ids and not t.get("deleted"):
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
