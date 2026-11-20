# Iter 329 helper: create TEST 'new' + 'loading' trips for Sand (Ravi tenant) — driver Loading card polish test
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    u = r.get("user") or r
    tok = r.get("token") or r.get("sessionToken")
    return {"Authorization": f"Bearer {tok}"}, u


A, au = login("9666505054", "2288")
D, du = login("9000000017", "9017")
cmd = sys.argv[1]
if cmd == "create":
    c = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")][0]
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")]
    lps = requests.get(f"{B}/api/loading_points", headers=A).json()
    mine = [(t["id"], t.get("status"), t.get("date")) for t in requests.get(f"{B}/api/trips", headers=D).json()
            if t.get("driverId") == du.get("driverId") and t.get("status") in ("new", "loading", "draft")]
    print("existing Sand trips:", mine)
    print("vehicles:", [(x["id"], x.get("number") or x.get("vehicleNumber")) for x in v][:5])
    print("lps:", [(x["id"], x.get("name")) for x in lps][:5])
    base = {"adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
            "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
            "driverId": du["driverId"]}
    out = {}
    if sys.argv[2:3] != ["noload"]:
        t = requests.post(f"{B}/api/trips", headers=A, json={**base, "siteLandmark": "TEST_LoadCard",
                          "status": "loading", "vehicleId": v[0]["id"],
                          "vehicleNumber": v[0].get("number") or v[0].get("vehicleNumber"),
                          "purchaseQuantity": 12.5, "purchaseRate": 850,
                          "loadingPointName": lps[0].get("name") if lps else "TEST_LP",
                          "loadingPointId": lps[0]["id"] if lps else None}).json()
        out["loading"] = t["id"]
        print("LOADING TRIP", {k: t.get(k) for k in ("id", "status", "vehicleNumber", "purchaseQuantity",
                                                     "purchaseRate", "loadingPointName", "assignedByName", "dcNo")})
    t2 = requests.post(f"{B}/api/trips", headers=A, json={**base, "siteLandmark": "TEST_NewCard", "status": "new"}).json()
    out["new"] = t2["id"]
    print("NEW TRIP", t2["id"])
    print(json.dumps(out))
elif cmd == "show":
    for tid in sys.argv[2:]:
        r = requests.get(f"{B}/api/trips", headers=A).json()
        t = next((x for x in r if x["id"] == tid), None)
        print(tid, t and {k: t.get(k) for k in ("status", "vehicleNumber", "purchaseQuantity", "purchaseRate",
                                                 "loadingPointName", "deliveryPlaceName")})
elif cmd == "clean":
    for tid in sys.argv[2:]:
        for b in [b for b in requests.get(f"{B}/api/driver_bhattas", headers=A).json() if b.get("tripId") == tid]:
            print("del bhatta", requests.delete(f"{B}/api/driver_bhattas/{b['id']}", headers=A).status_code)
        print("del trip", tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
