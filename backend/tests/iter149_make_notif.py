# Helper (iter149): as driver Sand, create a TEST_notif bhatta + its admin notification via API (mirrors driver-dashboard save)
import uuid
import requests

BASE = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
d = requests.post(f"{API}/signin", json={"phone": "9000000017", "pin": "9017"}, timeout=20).json()
u = d.get("user") or d
H = {"Authorization": f"Bearer {d['sessionToken']}"}
bid = "TEST_" + uuid.uuid4().hex[:10]
adm = u.get("createdBy")
r1 = requests.post(f"{API}/driver_bhattas", headers=H, json={"id": bid, "adminId": adm, "driverId": u["driverId"], "date": "2026-10-29", "amount": 2, "status": "pending", "note": "TEST_notif api", "vehicleId": "mu8pkeh7-c9l2ezi", "vehicleNumber": "TS08UJ7417"}, timeout=20)
r2 = requests.post(f"{API}/system_notifications", headers=H, json={"id": f"bhatta-{bid}", "adminId": adm, "kind": "driver_expense_added", "title": "Driver expense: ₹2.00", "body": "Sand  TS08UJ7417  29/10/2026\nTEST_notif api", "href": f"/driver/{u['driverId']}?section=bhatta", "targetRole": "admin", "excludeUserIds": [u["id"]], "readBy": []}, timeout=20)
print(r1.status_code, r2.status_code, f"bhatta-{bid}")
