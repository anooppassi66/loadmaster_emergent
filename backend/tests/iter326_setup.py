# Iter 326 helper: create / show / clean TEST 'new' trip for Sand (Ravi tenant) — Loading Point / Site Location current-location UI test
import os, sys, time, requests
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
    act = [(t["id"], t.get("status")) for t in requests.get(f"{B}/api/trips", headers=D).json()
           if t.get("driverId") == du.get("driverId") and t.get("status") == "loading"]
    print("existing loading trips for Sand:", act)
    lps = requests.get(f"{B}/api/loading_points", headers=A).json()
    print("loading_points count:", len(lps), [x["id"] for x in lps])
    t = requests.post(f"{B}/api/trips", headers=A, json={
        "adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
        "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
        "siteLandmark": "TEST_CurLocUI", "status": "new", "driverId": du["driverId"]}).json()
    print("TRIP", t["id"], "dc", t.get("dcNo"))
elif cmd == "show":
    tid = sys.argv[2]
    t = next(x for x in requests.get(f"{B}/api/trips", headers=A).json() if x["id"] == tid)
    print({k: t.get(k) for k in ("status", "vehicleId", "purchaseQuantity", "purchaseRate", "loadingPointName",
                                 "loadingAddress", "loadingLat", "loadingLng", "deliveryPlaceName", "deliveryAddress",
                                 "deliveryLat", "deliveryLng", "deliveryPlaceId")})
    lps = requests.get(f"{B}/api/loading_points", headers=A).json()
    print("loading_points:", [(x["id"], x.get("name")) for x in lps])
elif cmd == "clean":
    tid = sys.argv[2]
    for b in [b for b in requests.get(f"{B}/api/driver_bhattas", headers=A).json() if b.get("tripId") == tid]:
        print("del bhatta", requests.delete(f"{B}/api/driver_bhattas/{b['id']}", headers=A).status_code)
    print("del trip", requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
    for lp in sys.argv[3:]:
        print("del lp", lp, requests.delete(f"{B}/api/loading_points/{lp}", headers=A).status_code)
