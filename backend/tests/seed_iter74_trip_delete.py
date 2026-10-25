# Iteration 74 — seed/verify/cleanup for Trip Delete → linked expenses cleanup.
# Usage: python seed_iter74_trip_delete.py seed|status|cleanup
import os, sys, json, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
RAVI = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
H = {"X-User-Id": RAVI, "Content-Type": "application/json"}
TWINS = "mvlxy911-bn785vg"
STATE = "/tmp/iter74_state.json"
SUF = os.environ.get("SUF", "")
DAY = "2026-10-25T18:30:00.000Z"  # 26-10-2026 IST


def trip(tid, dc, status="published", qty=10, rate=700):
    return {
        "id": tid, "adminId": RAVI, "customerId": TWINS, "customerName": "Twins",
        "date": DAY, "dcNo": dc, "siteLandmark": "TEST_Site74", "materialId": "mu6m71x3-wgm5848",
        "materialName": "10MM", "quantity": qty, "rate": rate, "amount": qty * rate,
        "purchaseQuantity": qty, "purchaseRate": 500, "status": status, "billType": "non_gst",
        "paymentSource": "admin_paid", "createdByUserId": RAVI, "createdAt": "2026-10-25T15:00:00Z",
    }


def exp(eid, tid, amt, cat):
    return {"id": eid, "adminId": RAVI, "date": DAY, "amount": amt, "category": cat,
            "note": "TEST_iter74", "tripId": tid, "paymentSource": "admin_paid",
            "createdByUserId": RAVI, "createdAt": "2026-10-25T15:00:00Z"}


def seed():
    s = {
        "trips": {"A": "TEST74tripA" + SUF, "B": "TEST74tripB" + SUF, "C": "TEST74tripC" + SUF},
        "exps": {"A1": "TEST74expA1" + SUF, "A2": "TEST74expA2" + SUF, "ADV": "TEST74expADV" + SUF,
                 "C1": "TEST74expC1" + SUF},
    }
    rs = [
        requests.post(f"{BASE}/api/trips", json=trip("TEST74tripA" + SUF, "9741"), headers=H),
        requests.post(f"{BASE}/api/trips", json=trip("TEST74tripB" + SUF, "9742"), headers=H),
        requests.post(f"{BASE}/api/trips", json=trip("TEST74tripC" + SUF, "9743", status="cancelled"), headers=H),
        requests.post(f"{BASE}/api/expenses", json=exp("TEST74expA1" + SUF, "TEST74tripA" + SUF, 1000, "Fuel"), headers=H),
        requests.post(f"{BASE}/api/expenses", json=exp("TEST74expA2" + SUF, "TEST74tripA" + SUF, 200, "Loading Charges"), headers=H),
        requests.post(f"{BASE}/api/expenses", json=exp("TEST74expADV" + SUF, "TEST74tripA" + SUF, 300, "Driver Advance Used"), headers=H),
        requests.post(f"{BASE}/api/expenses", json=exp("TEST74expC1" + SUF, "TEST74tripC" + SUF, 450, "Fuel"), headers=H),
    ]
    for r in rs:
        print(r.status_code, r.text[:120])
    json.dump(s, open(STATE, "w"))


def status():
    trips = {t["id"]: t for t in requests.get(f"{BASE}/api/trips", headers=H).json()}
    exps = {e["id"]: e for e in requests.get(f"{BASE}/api/expenses", headers=H).json()}
    for t in ["TEST74tripA" + SUF, "TEST74tripB" + SUF, "TEST74tripC" + SUF]:
        print(t, "PRESENT" if t in trips else "GONE", trips.get(t, {}).get("status"))
    for e in ["TEST74expA1" + SUF, "TEST74expA2" + SUF, "TEST74expADV" + SUF, "TEST74expC1" + SUF]:
        print(e, "PRESENT" if e in exps else "GONE")


def cleanup():
    for t in ["TEST74tripA" + SUF, "TEST74tripB" + SUF, "TEST74tripC" + SUF]:
        print("del", t, requests.delete(f"{BASE}/api/trips/{t}", headers=H).status_code)
    for e in ["TEST74expA1" + SUF, "TEST74expA2" + SUF, "TEST74expADV" + SUF, "TEST74expC1" + SUF]:
        print("del", e, requests.delete(f"{BASE}/api/expenses/{e}", headers=H).status_code)


{"seed": seed, "status": status, "cleanup": cleanup}[sys.argv[1]]()
