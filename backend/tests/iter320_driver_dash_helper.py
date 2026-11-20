# Driver dashboard polish (iter320): inspect Sand's trips, create/cleanup a TEST_ trip assigned by Ravi to Sand
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def signin(phone, pin):
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    d = r.json()
    tok = d.get("sessionToken") or d.get("token") or (d.get("session") or {}).get("token")
    return tok, d


def main():
    cmd = sys.argv[1]
    rt, rd = signin("9666505054", "2288")
    h = {"Authorization": f"Bearer {rt}"}
    ravi = rd.get("user") or rd
    if cmd == "inspect":
        st, sd = signin("9000000017", "9017")
        su = sd.get("user") or sd
        print("sand", su.get("id"), su.get("driverId"), su.get("createdBy"))
        trips = requests.get(f"{BASE}/api/trips", headers=h).json()
        mine = [t for t in trips if t.get("driverId") == su.get("driverId")]
        print("ravi trips", len(trips), "sand trips", len(mine))
        for t in mine:
            print(t.get("id"), t.get("status"), t.get("date"), t.get("customerName"), t.get("siteLandmark"))
        print("ravi id", ravi.get("id"))
    elif cmd == "create":
        st, sd = signin("9000000017", "9017")
        su = sd.get("user") or sd
        did = su.get("driverId")
        drv = requests.get(f"{BASE}/api/drivers/{did}", headers=h)
        dj = drv.json() if drv.ok else {}
        mats = requests.get(f"{BASE}/api/materials", headers=h).json()
        custs = requests.get(f"{BASE}/api/customers", headers=h).json()
        vehs = requests.get(f"{BASE}/api/vehicles", headers=h).json()
        m, c = mats[0], custs[0]
        v = vehs[0] if vehs else {}
        body = {"adminId": ravi.get("id"), "customerId": c["id"], "customerName": c.get("name"),
                "date": sys.argv[2] if len(sys.argv) > 2 else "2026-11-20",
                "materialId": m["id"], "materialName": m.get("name"), "status": "new",
                "driverId": did, "driverName": dj.get("name") or "Sand",
                "vehicleId": v.get("id"), "vehicleNumber": v.get("number") or v.get("vehicleNumber"),
                "quantity": 10, "rate": 100, "amount": 1000,
                "siteLandmark": "TEST_iter320_site", "assignedByName": ravi.get("name"),
                "createdByUserId": ravi.get("id"), "createdByName": ravi.get("name")}
        r = requests.post(f"{BASE}/api/trips", json=body, headers=h)
        print("trip", r.status_code, r.text[:300])
    elif cmd == "cleanup":
        for tid in sys.argv[2:]:
            r = requests.delete(f"{BASE}/api/trips/{tid}", headers=h)
            print("del", tid, r.status_code, r.text[:120])
            print("GET after", requests.get(f"{BASE}/api/trips/{tid}", headers=h).status_code)


main()
