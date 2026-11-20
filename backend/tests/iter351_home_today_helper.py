# Iter 351 helper (read-only): compute expected Home "Today" strip values for Admin Ravi
import os, sys, json, requests
from datetime import datetime, timedelta, timezone
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")
r = requests.post(f"{B}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
A = {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}


def lst(path):
    d = requests.get(f"{B}{path}", headers=A).json()
    return d if isinstance(d, list) else d.get("items") or d.get("trips") or d.get("payments") or []


trips, pays = lst("/api/trips"), lst("/api/payments")
print("trips total", len(trips), "payments total", len(pays))
for tzname, off in (("UTC", 0), ("IST", 5.5)):
    now = datetime.now(timezone.utc) + timedelta(hours=off)
    today = now.strftime("%Y-%m-%d")

    def local_date(v):
        if not v:
            return ""
        if len(v) <= 10:
            return v
        try:
            d = datetime.fromisoformat(v.replace("Z", "+00:00"))
            if d.tzinfo is None:
                return v[:10]
            return (d.astimezone(timezone.utc) + timedelta(hours=off)).strftime("%Y-%m-%d")
        except Exception:
            return v[:10]

    t = [x for x in trips if local_date(x.get("date")) == today and x.get("status") != "cancelled"]
    q = sum(float(x.get("quantity") or 0) for x in t if x.get("status") != "new")
    c = sum(float(p.get("amount") or 0) for p in pays if local_date(p.get("date")) == today)
    print(tzname, today, "trips", len(t), "qty", round(q, 2), "collected", c)
    if len(sys.argv) > 1:
        for x in t:
            print("  ", x.get("id"), x.get("date"), x.get("status"), x.get("quantity"), x.get("customerName"))
# sample date formats
print("sample trip dates", [x.get("date") for x in trips[:3]], "sample pay dates", [p.get("date") for p in pays[:3]])
