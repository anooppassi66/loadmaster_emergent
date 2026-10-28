# Iteration 135 helper: create/delete TEST_ trip (status new) for Loading sheet Pay Now check
import os, sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"}).json()
tok = j.get("token") or j.get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
if sys.argv[1] == "create":
    trips = requests.get(B + "/api/trips", headers=H).json()
    src = trips[0]
    body = {"customerId": src["customerId"], "materialId": src["materialId"], "date": src["date"],
            "dcNo": "TEST_PAYNOW", "quantity": 10, "rate": 100, "amount": 1000,
            "purchaseQuantity": 10, "purchaseRate": 50, "status": "new"}
    r = requests.post(B + "/api/trips", json=body, headers=H)
    t = r.json()
    print(r.status_code, t.get("id"), t.get("status"), "existing:", src["id"], src.get("status"))
    print("statuses:", sorted({x.get("status") for x in trips if isinstance(x, dict)}, key=str))
else:
    r = requests.delete(B + f"/api/trips/{sys.argv[2]}", headers=H)
    print("delete", r.status_code)
    print("get", requests.get(B + f"/api/trips/{sys.argv[2]}", headers=H).status_code)
