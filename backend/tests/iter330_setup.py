# Iter 330 helper: extra TEST trips for Sand (draft / completed / past-dated new with long name) + patch existing ones
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login("9666505054", "2288")
D, du = login("9000000017", "9017")
cmd = sys.argv[1]
if cmd == "create":
    loading_id, new_id = sys.argv[2], sys.argv[3]
    c = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")][0]
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")][0]
    base = {"adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
            "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
            "driverId": du["driverId"], "vehicleId": v["id"], "vehicleNumber": v.get("number") or v.get("vehicleNumber"),
            "purchaseQuantity": 10, "purchaseRate": 1000, "loadingPointName": "Loading Point 1",
            "loadingPointId": "mv074apu-druhqiv"}
    out = {}
    for st in ("draft", "completed"):
        t = requests.post(f"{B}/api/trips", headers=A, json={**base, "siteLandmark": f"TEST_{st}Site", "status": st}).json()
        r = requests.patch(f"{B}/api/trips/{t['id']}", headers=A, json={"status": st, "assignedByName": "Ravindar", "dcNo": "7"})
        out[st] = t["id"]
        print(st, t["id"], t.get("status"), r.status_code, r.json().get("status") if r.ok else r.text[:200])
    y = time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400 * 2))
    t = requests.post(f"{B}/api/trips", headers=A, json={**base, "status": "new", "date": y, "siteLandmark": "TEST_PastSite",
                      "customerName": "TEST_Very Long Customer Name Private Limited Infrastructure Projects Hyderabad"}).json()
    out["pastnew"] = t["id"]
    print("pastnew", t["id"], t.get("customerName"))
    print(requests.patch(f"{B}/api/trips/{loading_id}", headers=A, json={"assignedByName": "Ravindar", "dcNo": "12",
          "loadingLat": 17.4893397, "loadingLng": 78.3978016}).status_code)
    print(requests.patch(f"{B}/api/trips/{new_id}", headers=A, json={"assignedByName": "Ravindar"}).status_code)
    print(json.dumps(out))
elif cmd == "show":
    r = requests.get(f"{B}/api/trips", headers=A).json()
    for tid in sys.argv[2:]:
        t = next((x for x in r if x["id"] == tid), None)
        print(tid, t and {k: t.get(k) for k in ("status", "date", "customerName", "dcNo", "assignedByName", "deliveryPlaceName",
                                                 "purchaseQuantity", "purchaseRate", "loadingPointName", "siteLandmark")})
