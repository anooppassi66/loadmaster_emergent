# Iteration 73 helper — verify trip <-> linked expenses (expense.tripId) via API
import os, sys, json, requests
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
H = {"X-User-Id": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"}
TID = sys.argv[1]
trips = requests.get(f"{BASE}/api/trips", headers=H, timeout=30).json()
t = [x for x in trips if x.get("id") == TID]
print("trip found:", len(t))
if t:
    tr = t[0]
    print(json.dumps({k: tr.get(k) for k in ["id", "customerName", "siteLandmark", "materialName", "driverName", "quantity", "rate", "amount", "purchaseQuantity", "purchaseRate", "date", "dcNo", "tripFuel", "tripOtherExpenses", "deleted"]}, default=str))
exps = requests.get(f"{BASE}/api/expenses", headers=H, timeout=30).json()
mine = [e for e in exps if e.get("tripId") == TID]
print("linked expenses:", len(mine))
for e in mine:
    print(json.dumps({k: e.get(k) for k in ["id", "category", "amount", "tripId", "date", "deleted", "paymentSource"]}))
if len(sys.argv) > 2 and sys.argv[2] == "--allowances":
    for coll in ["driverAllowances", "driver_allowances", "bhatta"]:
        r = requests.get(f"{BASE}/api/{coll}", headers=H, timeout=30)
        if r.status_code == 200:
            rows = [a for a in r.json() if a.get("tripId") == TID]
            print(coll, "linked:", json.dumps(rows)[:600])
