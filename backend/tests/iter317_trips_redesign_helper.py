# Trips redesign: create/delete a TEST_ supervisor under Task + a TEST_ supervisor draft trip (purchase side) for UI checks
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
TASK = "mvrlsc83-iyunfoj"


def signin(phone, pin):
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    d = r.json()
    return d.get("sessionToken") or d.get("token") or (d.get("session") or {}).get("token"), d


def main():
    cmd = sys.argv[1]
    t, _ = signin("6363636363", "2288")
    h = {"Authorization": f"Bearer {t}"}
    if cmd == "setup":
        phone = sys.argv[2]
        r = requests.post(f"{BASE}/api/users", json={"name": "TEST_TripsSup", "phone": phone, "pin": "3164",
                                                     "role": "supervisor", "createdBy": TASK}, headers=h)
        sup = r.json()
        print("sup", r.status_code, sup.get("id"))
        st, sd = signin(phone, "3164")
        print("sup signin token?", bool(st), str(sd)[:200])
        sh = {"Authorization": f"Bearer {st}"}
        mats = requests.get(f"{BASE}/api/materials", headers=h).json()
        custs = requests.get(f"{BASE}/api/customers", headers=h).json()
        m = mats[0] if mats else {}
        c = custs[0] if custs else {}
        body = {"adminId": TASK, "customerId": c.get("id"), "customerName": c.get("name"), "date": "2026-11-18",
                "materialId": m.get("id"), "materialName": m.get("name"), "status": "draft",
                "purchaseQuantity": 10, "purchaseRate": 123, "quantity": 0, "rate": 0, "amount": 0,
                "siteLandmark": "TEST_trips_redesign", "createdByUserId": sup.get("id"), "createdByName": "TEST_TripsSup"}
        r2 = requests.post(f"{BASE}/api/trips", json=body, headers=sh)
        print("trip", r2.status_code, json.dumps({k: r2.json().get(k) for k in ("id", "status", "amount", "purchaseQuantity", "purchaseRate")}))
    elif cmd == "cleanup":
        trip_id, sup_id = sys.argv[2], sys.argv[3]
        if trip_id != "-":
            r = requests.delete(f"{BASE}/api/trips/{trip_id}", headers=h)
            print("trip del", r.status_code, r.text[:120])
            print("GET after", requests.get(f"{BASE}/api/trips/{trip_id}", headers=h).status_code)
        r = requests.delete(f"{BASE}/api/users/{sup_id}", headers=h)
        print("sup del", r.status_code, r.text[:120])


main()
