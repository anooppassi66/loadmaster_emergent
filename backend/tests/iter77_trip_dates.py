# Iteration 77 — analyze trip date formats for Ravi tenant (All Trips vs Customer Details date parity).
# Usage: python iter77_trip_dates.py analyze | get <id> | setdate <id> <iso>
import os, sys, re, requests, collections

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
RAVI = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
H = {"X-User-Id": RAVI, "Content-Type": "application/json"}
TWINS = "mvlxy911-bn785vg"


def trips():
    return requests.get(f"{BASE}/api/trips", headers=H).json()


def analyze():
    ts = [t for t in trips() if t.get("adminId") == RAVI]
    fmt = collections.Counter()
    for t in ts:
        d = t.get("date") or ""
        if re.match(r"^\d{4}-\d{2}-\d{2}$", d): k = "ymd"
        elif re.match(r"^\d{1,2}[-/]\d{1,2}[-/]\d{4}$", d): k = "dmy"
        elif re.match(r"^\d{4}-\d{2}-\d{2}T18:30:00(\.000)?Z$", d): k = "ist-midnight"
        elif "T" in d: k = "other-ts"
        else: k = "other:" + d
        fmt[k] += 1
        if k not in ("ist-midnight",):
            print(k, t["id"], d, t.get("customerName"), t.get("dcNo"))
    print("formats", dict(fmt), "total", len(ts))
    tw = [t for t in ts if t.get("customerId") == TWINS]
    print("twins trips", len(tw))
    for t in sorted(tw, key=lambda x: x.get("date", ""))[-15:]:
        print(" ", t["id"], t.get("date"), t.get("dcNo"), t.get("status"))


def get(tid):
    print([ (t["id"], t["date"], t.get("updatedAt")) for t in trips() if t["id"] == tid])


def setdate(tid, iso):
    r = requests.patch(f"{BASE}/api/trips/{tid}", json={"date": iso}, headers=H)
    print(r.status_code, r.text[:200])


cmd = sys.argv[1]
if cmd == "analyze": analyze()
elif cmd == "get": get(sys.argv[2])
elif cmd == "setdate": setdate(sys.argv[2], sys.argv[3])
