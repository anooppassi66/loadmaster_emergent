# Iteration 75 — seed/cleanup trips for All Trips compact-card redesign UI test.
# Usage: SUF=<unique> python seed_iter75_compact_card.py seed|status|cleanup
import os, sys, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
RAVI = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
H = {"X-User-Id": RAVI, "Content-Type": "application/json"}
TWINS = "mvlxy911-bn785vg"
VEH = "mtvgkkim-vy4nk20"   # TS31TA0524 (Ravi tenant)
DRV = "mv4yn6ii-042nagj"   # Ramesh (Ravi tenant)
SUF = os.environ.get("SUF", "")
DAY = "2026-10-24T18:30:00.000Z"  # 25-10-2026 IST
RED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="
GRN = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
IDS = ["TEST75A" + SUF, "TEST75B" + SUF, "TEST75C" + SUF, "TEST75D" + SUF]


def trip(tid, dc, status="published", qty=10, rate=700, **kw):
    t = {
        "id": tid, "adminId": RAVI, "customerId": TWINS, "customerName": "Twins",
        "date": DAY, "dcNo": dc, "siteLandmark": "TEST_Site75 Very Long Landmark Name Kukatpally Hyderabad",
        "materialId": "mu6m71x3-wgm5848", "materialName": "10MM", "quantity": qty, "rate": rate,
        "amount": qty * rate, "purchaseQuantity": qty, "purchaseRate": 500, "status": status,
        "billType": "non_gst", "paymentSource": "admin_paid", "createdByUserId": RAVI,
        "createdAt": "2026-10-25T09:00:00Z", "vehicleId": VEH, "driverId": DRV, "distanceKm": 42,
    }
    t.update(kw)
    return t


def seed():
    rs = [
        requests.post(f"{BASE}/api/trips", json=trip(IDS[0], "9751", billPhoto=RED, royaltyPhoto=GRN, podPhoto=RED), headers=H),
        requests.post(f"{BASE}/api/trips", json=trip(IDS[1], "9752", royaltyPhoto=GRN, podPhoto=GRN, distanceKm=17), headers=H),
        requests.post(f"{BASE}/api/trips", json=trip(IDS[2], "9753", billPhoto=GRN, qty=12, rate=1250), headers=H),
        requests.post(f"{BASE}/api/trips", json=trip(IDS[3], "9754", status="draft", billPhoto=RED, rate=0, qty=8), headers=H),
    ]
    for r in rs:
        print(r.status_code, r.text[:100])


def status():
    trips = {t["id"]: t for t in requests.get(f"{BASE}/api/trips", headers=H).json()}
    for t in IDS:
        print(t, "PRESENT" if t in trips else "GONE", trips.get(t, {}).get("status"))


def cleanup():
    for t in IDS:
        print("del", t, requests.delete(f"{BASE}/api/trips/{t}", headers=H).status_code)


{"seed": seed, "status": status, "cleanup": cleanup}[sys.argv[1]]()
