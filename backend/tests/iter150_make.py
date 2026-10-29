# Iteration 150 helper: create one TEST_ bhatta + its notification as driver Sand; prints bid and Sand token
import requests, uuid
API = [l.split("=",1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/") + "/api"
ravi = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}).json()
sand = requests.post(f"{API}/signin", json={"phone": "9000000017", "pin": "9017"}).json()
su = sand.get("user") or sand; ru = ravi.get("user") or ravi
bid = "TEST_" + uuid.uuid4().hex[:10]
requests.post(f"{API}/driver_bhattas", headers={"Authorization": f"Bearer {sand['sessionToken']}"}, json={
    "id": bid, "adminId": ru["id"], "driverId": su["driverId"], "date": "2026-10-29", "amount": 1, "status": "pending",
    "note": "TEST_remote", "vehicleId": "mtvgkkim-vy4nk20", "vehicleNumber": "TS31TA0524"}).raise_for_status()
requests.post(f"{API}/system_notifications", headers={"Authorization": f"Bearer {sand['sessionToken']}"}, json={
    "id": f"bhatta-{bid}", "adminId": ru["id"], "kind": "driver_expense_added", "title": "Driver expense: ₹1.00",
    "body": "Sand  TS31TA0524  29/10/2026\nTEST_remote", "href": f"/driver/{su['driverId']}?section=bhatta",
    "targetRole": "admin", "excludeUserIds": [su["id"]], "readBy": []}).raise_for_status()
print(bid, sand["sessionToken"])
