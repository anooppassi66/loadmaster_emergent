# Iter 331 helper: create/cleanup TEST draft trips for Trips-tab Draft card redesign (Ravi admin)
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
    base = {"adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
            "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
            "driverId": du["driverId"], "vehicleId": v["id"], "vehicleNumber": v.get("number") or v.get("vehicleNumber"),
            "purchaseQuantity": 23.6, "purchaseRate": 550, "status": "draft"}
    out = {}
    specs = {
        "coord": {**base, "loadingPointName": "17.49068, 78.39773", "siteLandmark": "17.4, 78.3"},
        "nosale": {**base, "loadingPointName": "Loading Point 1", "siteLandmark": "TEST_DraftSite"},
        "withsale": {**base, "loadingPointName": "Loading Point 1", "siteLandmark": "TEST_SaleSite",
                     "quantity": 20, "rate": 900, "amount": 18000},
        "published": {**base, "status": "completed", "loadingPointName": "Loading Point 1",
                      "siteLandmark": "TEST_PubSite", "quantity": 12.5, "rate": 800, "amount": 10000},
    }
    for k, p in specs.items():
        t = requests.post(f"{B}/api/trips", headers=A, json=p).json()
        if t.get("status") != p["status"]:
            requests.patch(f"{B}/api/trips/{t['id']}", headers=A, json={"status": p["status"]})
        out[k] = t["id"]
    print(json.dumps(out))
elif cmd == "show":
    r = requests.get(f"{B}/api/trips", headers=A).json()
    for tid in sys.argv[2:]:
        t = next((x for x in r if x["id"] == tid), None)
        print(tid, t and {k: t.get(k) for k in ("status", "quantity", "rate", "amount", "purchaseQuantity",
                                                 "purchaseRate", "loadingPointName", "siteLandmark", "billPhoto")})
elif cmd == "delete":
    for tid in sys.argv[2:]:
        print(tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
