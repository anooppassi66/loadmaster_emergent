# Iter 324 helper: create / inspect / clean TEST trip for Edit Loading UI test (Ravi tenant, driver Sand)
import os, sys, json, time, requests
B = "https://customer-trips.preview.emergentagent.com"


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    u = r.get("user") or r
    tok = r.get("token") or r.get("sessionToken")
    return {"Authorization": f"Bearer {tok}", "X-User-Id": u["id"]}, u


A, au = login("9666505054", "2288")
D, du = login("9000000017", "9017")
cmd = sys.argv[1]
if cmd == "create":
    c = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")][0]
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")]
    act = [t["id"] for t in requests.get(f"{B}/api/trips", headers=D).json() if t.get("driverId") == du.get("driverId") and t.get("status") == "loading"]
    print("existing loading trips for Sand:", act)
    print("vehicles:", [(x["id"], x.get("number") or x.get("vehicleNumber")) for x in v])
    t = requests.post(f"{B}/api/trips", headers=A, json={
        "adminId": au.get("adminId") or au["id"], "customerId": c["id"], "customerName": c.get("name"),
        "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
        "siteLandmark": "TEST_EditLoadUI", "status": "new", "driverId": du["driverId"]}).json()
    r = requests.patch(f"{B}/api/trips/{t['id']}", headers=D, json={
        "status": "loading", "vehicleId": v[0]["id"], "loadingPointName": "TEST_Koti",
        "loadingLat": 17.38, "loadingLng": 78.48, "purchaseQuantity": 10, "purchaseRate": 500, "paymentSource": "self"})
    print("TRIP", t["id"], "dc", t.get("dcNo"), r.status_code)
elif cmd == "show":
    tid = sys.argv[2]
    t = next(x for x in requests.get(f"{B}/api/trips", headers=A).json() if x["id"] == tid)
    print({k: t.get(k) for k in ("status", "vehicleId", "purchaseQuantity", "purchaseRate", "loadingPointName", "date", "driverId")})
    bs = [b for b in requests.get(f"{B}/api/driver_bhattas", headers=A).json() if b.get("tripId") == tid]
    print("bhattas:", [(b["id"], b.get("amount"), b.get("deleted")) for b in bs])
elif cmd == "clean":
    tid = sys.argv[2]
    for b in [b for b in requests.get(f"{B}/api/driver_bhattas", headers=A).json() if b.get("tripId") == tid]:
        print("del bhatta", requests.delete(f"{B}/api/driver_bhattas/{b['id']}", headers=A).status_code)
    print("del trip", requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
