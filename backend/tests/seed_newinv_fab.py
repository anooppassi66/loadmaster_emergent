# Seed for New Invoice FAB tests: TEST_ AP (37) GST customer + 1 pending GST trip. Run with arg "cleanup" to remove.
import os, sys, json, requests, time
BASE = open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"}).json(); tok = tok.get("token") or tok.get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    qs = requests.get(f"{BASE}/api/quotes", headers=H).json()
    cs = requests.get(f"{BASE}/api/customers", headers=H).json()
    test_ids = {c["id"] for c in cs if c.get("name", "").startswith("TEST_")}
    since = sys.argv[2] if len(sys.argv) > 2 else "9999"
    for q in qs:
        if q.get("customerId") in test_ids or (q.get("createdAt", "") >= since and q.get("customerId") == "mvw3w5u6-lr6v9h2"):
            print("del quote", q.get("number"), requests.delete(f"{BASE}/api/quotes/{q['id']}", headers=H).status_code)
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("customerId") in test_ids:
            print("del trip", requests.delete(f"{BASE}/api/trips/{t['id']}", headers=H).status_code)
    for cid in test_ids:
        print("del cust", requests.delete(f"{BASE}/api/customers/{cid}", headers=H).status_code)
    sys.exit(0)
now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
c = requests.post(f"{BASE}/api/customers", headers=H, json={
    "adminId": "mvrlsc83-iyunfoj", "name": "TEST_AP Builders", "customerType": "gst", "gstin": "37ABCDE1234F1Z5",
    "address": "Vijayawada", "phone": "9000011122", "openingBalance": 0, "createdAt": now})
print("cust", c.status_code, c.text[:300])
cid = c.json()["id"]
t = requests.post(f"{BASE}/api/trips", headers=H, json={
    "adminId": "mvrlsc83-iyunfoj", "customerId": cid, "customerName": "TEST_AP Builders", "amount": 8000, "quantity": 10, "rate": 800,
    "materialId": "mvrmgm2n-o9jgr9q", "materialName": "Robo Sand", "status": "published", "billType": "gst",
    "gstTrip": True, "date": now, "createdAt": now, "dcNo": "T901", "vehicleNumber": "TS31TA0524"})
print("trip", t.status_code, t.text[:300])
print("CID", cid)
