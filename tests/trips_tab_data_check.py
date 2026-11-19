# Data check for Trips tab redesign: per-month GST/Non-GST/Draft counts & amounts for an admin (read-only)
import os, sys, json, collections, requests
from datetime import datetime, timedelta

BASE = os.environ["BASE_URL"].rstrip("/")
phone, pin = sys.argv[1], sys.argv[2]
r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
print("signin", r.status_code)
d = r.json()
tok = d.get("sessionToken") or d.get("token")
user = d.get("user") or d
print("user", user.get("id"), user.get("role"), user.get("name"), "keys", list(d.keys()))
h = {"Authorization": f"Bearer {tok}"}
tr = requests.get(f"{BASE}/api/trips", headers=h)
print("trips", tr.status_code)
trips = tr.json()
if isinstance(trips, dict):
    trips = trips.get("items") or trips.get("data") or []
uid = user.get("id")
scope = [t for t in trips if t.get("adminId") == uid] if user.get("role") != "super_admin" else trips
print("total", len(trips), "scoped", len(scope))


def mkey(iso):
    if not iso:
        return ""
    if len(iso) == 10:
        return iso[:7]
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00")) + timedelta(hours=5, minutes=30)
        return dt.strftime("%Y-%m")
    except Exception:
        return iso[:7]


agg = collections.defaultdict(lambda: {"gst": [0, 0.0], "ng": [0, 0.0], "draft": 0})
for t in scope:
    if t.get("deleted") or t.get("status") in ("new", "loading", "cancelled"):
        continue
    m = mkey(t.get("date", ""))
    if t.get("status") == "draft":
        agg[m]["draft"] += 1
    else:
        k = "gst" if t.get("billType") == "gst" else "ng"
        agg[m][k][0] += 1
        agg[m][k][1] += t.get("amount") or 0
for m in sorted(agg):
    print(m, json.dumps(agg[m]))
