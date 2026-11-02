# Iteration 219 helper (sale prefill retest): seed/inspect/cleanup TEST_ draft trips (Task admin) for Edit Draft vs Approve & Publish navigation
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
j = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
CNAME = "TEST_DraftNav Cust"

if cmd == "seed":
    c = requests.post(f"{BASE}/api/customers", headers=H, json={"name": CNAME, "customerType": "non_gst", "phone": "9000099971", "adminId": j["id"]}).json()
    mats = requests.get(f"{BASE}/api/materials", headers=H).json()
    vehs = requests.get(f"{BASE}/api/vehicles", headers=H).json()
    mat = mats[0]
    veh = vehs[0] if vehs else None
    drvs = requests.get(f"{BASE}/api/drivers", headers=H).json()
    drv = next((d for d in drvs if d.get("active", True) is not False), drvs[0] if drvs else None)
    out = {"cust": c["id"], "mat": mat.get("name"), "veh": (veh or {}).get("number") or (veh or {}).get("vehicleNumber"), "trips": []}
    for q, r in ((12, 500), (0, 0)):
        t = requests.post(f"{BASE}/api/trips", headers=H, json={
            "customerId": c["id"], "materialId": mat["id"], "vehicleId": (veh or {}).get("id"),
            "date": __import__("datetime").datetime.utcnow().strftime("%Y-%m-%dT06:00:00.000Z"), "quantity": q, "rate": r, "amount": q * r,
            "purchaseQuantity": 10, "purchaseRate": 300, "siteLandmark": "TEST Site Nav",
            "status": "draft", "gstTrip": False, "adminId": c.get("adminId"), "createdByUserId": j["id"]}).json()
        if drv:
            requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"driverId": drv["id"]})
        out["trips"].append(t.get("id"))
    print(json.dumps(out))
elif cmd == "state":
    cids = {c["id"] for c in requests.get(f"{BASE}/api/customers", headers=H).json() if c.get("name") == CNAME}
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("customerId") in cids and not t.get("deleted"):
            print(json.dumps({k: t.get(k) for k in ("id", "status", "quantity", "rate", "amount", "purchaseQuantity", "purchaseRate", "vehicleId", "driverId", "approvedByUserId", "dcNo")}))
elif cmd == "cleanup":
    cids = {c["id"] for c in requests.get(f"{BASE}/api/customers", headers=H).json() if c.get("name") == CNAME}
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("customerId") in cids and not t.get("deleted"):
            print("del trip", t["id"], requests.delete(f"{BASE}/api/trips/{t['id']}", headers=H).status_code)
    for c in cids:
        print("del cust", c, requests.delete(f"{BASE}/api/customers/{c}", headers=H).status_code)
