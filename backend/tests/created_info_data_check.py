# Data check helper for trip "created by" card line (iteration 140)
import os, requests, collections
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
for phone, pin in [("9666888937", "1111"), ("9666505054", "2288")]:
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    print(phone, r.status_code, list(d.keys())[:8])
    if not tok:
        continue
    h = {"Authorization": f"Bearer {tok}"}
    trips = requests.get(f"{BASE}/api/trips", headers=h).json()
    users = requests.get(f"{BASE}/api/users", headers=h).json()
    if isinstance(trips, dict):
        trips = trips.get("items") or trips.get("trips") or []
    uids = {u["id"] for u in users} if isinstance(users, list) else set()
    stats = collections.Counter()
    samples = []
    for t in trips:
        uid = t.get("loadingByUserId") or t.get("createdByUserId")
        known = uid in uids
        stats[(bool(uid), known, bool(t.get("loadingByName")), bool(t.get("createdAt")))] += 1
        if not known and len(samples) < 5:
            samples.append((t["id"], uid, t.get("loadingByName"), t.get("createdAt"), t.get("status")))
    print(" trips", len(trips), "users", len(uids))
    print(" (hasUid, uidKnown, hasLoadingByName, hasCreatedAt) ->", dict(stats))
    print(" unknown-creator samples:", samples)
