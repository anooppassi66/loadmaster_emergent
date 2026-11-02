# Iteration 224 helper: simulate a LEGACY sent invoice by stripping '<tripId>-item' ids from a TEST_ customer's invoice lines
import sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cid = sys.argv[1]
for q in requests.get(B + "/api/quotes", headers=H).json():
    if q.get("customerId") == cid and q.get("documentType") == "invoice":
        items = [{k: v for k, v in it.items() if k != "id"} for it in q.get("items", [])]
        r = requests.patch(B + f"/api/quotes/{q['id']}", headers=H, json={"items": items})
        print(q["id"], q.get("number"), r.status_code, r.text[:200])
