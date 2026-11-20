# Iter 332 helper: create/cleanup TEST trips (new/new-unassigned/loading/completed/cancelled) for admin Trip Overview redesign (Ravi)
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login("9666505054", "2288")
cmd = sys.argv[1]
if cmd == "create":
    D, du = login("9000000017", "9017")
    c = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")][0]
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")][0]
    lps = requests.get(f"{B}/api/loading_points", headers=A).json()
    lp = lps[0] if lps else {}
    base = {"adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
            "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d")}
    drv = {"driverId": du["driverId"], "driverName": du.get("name")}
    veh = {"vehicleId": v["id"], "vehicleNumber": v.get("number") or v.get("vehicleNumber"),
           "loadingPointName": lp.get("name") or "TEST_LP", "loadingPointId": lp.get("id"),
           "purchaseQuantity": 12.5, "purchaseRate": 850}
    specs = {
        "new_unassigned": {**base, "siteLandmark": "TEST_OvNewU", "status": "new"},
        "new_driver": {**base, **drv, "siteLandmark": "TEST_OvNewD", "status": "new"},
        "loading": {**base, **drv, **veh, "siteLandmark": "TEST_OvLoad", "status": "loading"},
        "completed": {**base, **drv, **veh, "siteLandmark": "TEST_OvDone", "status": "completed", "dcNo": "TEST-DC-77"},
        "cancelled": {**base, **drv, "siteLandmark": "TEST_OvCanc", "status": "new"},
    }
    out = {}
    for k, p in specs.items():
        t = requests.post(f"{B}/api/trips", headers=A, json=p).json()
        if t.get("status") != p["status"]:
            requests.patch(f"{B}/api/trips/{t['id']}", headers=A, json={"status": p["status"]})
        out[k] = t["id"]
    requests.patch(f"{B}/api/trips/{out['cancelled']}", headers=A,
                   json={"status": "cancelled", "cancelledAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z")})
    print(json.dumps(out))
elif cmd == "show":
    r = requests.get(f"{B}/api/trips", headers=A).json()
    for tid in sys.argv[2:]:
        t = next((x for x in r if x["id"] == tid), None)
        print(tid, t and {k: t.get(k) for k in ("status", "driverName", "vehicleNumber", "purchaseQuantity",
                                                 "purchaseRate", "loadingPointName", "siteLandmark", "dcNo", "deleted")})
elif cmd == "delete":
    for tid in sys.argv[2:]:
        for b in [b for b in requests.get(f"{B}/api/driver_bhattas", headers=A).json() if b.get("tripId") == tid]:
            print("del bhatta", requests.delete(f"{B}/api/driver_bhattas/{b['id']}", headers=A).status_code)
        print(tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
