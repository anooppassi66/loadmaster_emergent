# Iteration 223 helper: dump TEST_Conv customer quotes with item ids + pendingTripIds (trip-line-removal sync check)
import sys, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cid = sys.argv[1]
for q in requests.get(B + "/api/quotes", headers=H).json():
    if q.get("customerId") == cid:
        print(q["id"], q.get("number"), q.get("status"), q.get("total"), "pending=", q.get("pendingTripIds"),
              "items=", [(i.get("id"), i.get("qty"), i.get("rate")) for i in q.get("items", [])])
