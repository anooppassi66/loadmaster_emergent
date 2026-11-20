# Iter 334 helper: create/cleanup a TEST_ supervisor under Ravi + a supervisor-owned draft (Trips row sheet role checks)
import os, sys, time, json, random, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login("9666505054", "2288")
cmd = sys.argv[1]
if cmd == "create":
    phone = "98" + str(random.randint(10000000, 99999999))
    u = requests.post(f"{B}/api/users", headers=A, json={"name": "TEST_Sup", "phone": phone, "pin": "4321",
                                                          "role": "supervisor", "adminId": au.get("adminId") or au["id"]})
    u = u.json()
    S, su = login(phone, "4321")
    c = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")][0]
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")][0]
    D, du = login("9000000017", "9017")
    t = requests.post(f"{B}/api/trips", headers=S, json={
        "adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
        "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
        "driverId": du["driverId"], "vehicleId": v["id"], "vehicleNumber": v.get("number"),
        "purchaseQuantity": 29.3, "purchaseRate": 550, "status": "draft",
        "loadingPointName": "Loading Point 1", "siteLandmark": "TEST_SupSite", "createdByUserId": su.get("id")})
    print(json.dumps({"userId": u.get("id"), "phone": phone, "tripId": t.json().get("id"), "tstatus": t.status_code,
                      "trip": {k: t.json().get(k) for k in ("status", "createdByUserId")}}))
elif cmd == "delete":
    uid, tid = sys.argv[2], sys.argv[3]
    print("trip", requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
    print("user", requests.delete(f"{B}/api/users/{uid}", headers=A).status_code)
