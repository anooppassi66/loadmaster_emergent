# Iteration 151: cleanup helper — soft-deletes any live TEST_ bhattas (note/id TEST_) and their bhatta-<id> notifications
import sys
import requests

BASE_URL = ""
with open("/app/frontend/.env") as f:
    for line in f:
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"

tok = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20).json()["sessionToken"]
H = {"Authorization": f"Bearer {tok}"}
extra = sys.argv[1:]
s = requests.get(f"{API}/sync", headers=H, timeout=60).json()
live = [b for b in s.get("driver_bhattas", []) if not b.get("deleted") and
        (str(b.get("id", "")).startswith("TEST_") or str(b.get("note", "")).startswith("TEST_") or b.get("id") in extra)]
for b in live:
    print("delete bhatta", b["id"], requests.delete(f"{API}/driver_bhattas/{b['id']}", headers=H, timeout=20).status_code)
    print("delete notif", requests.delete(f"{API}/system_notifications/bhatta-{b['id']}", headers=H, timeout=20).status_code)
notifs = requests.get(f"{API}/system_notifications", headers=H, timeout=20).json()
left = [n["id"] for n in notifs if "TEST_" in n["id"] or "TEST_" in str(n.get("body", ""))]
for nid in left:
    print("delete stray notif", nid, requests.delete(f"{API}/system_notifications/{nid}", headers=H, timeout=20).status_code)
print("remaining live TEST_ bhattas:", len(live) and "cleaned" or 0, "stray notifs:", len(left))
