# Helper (iter149): inspect / cleanup TEST_notif bhatta + notification via API. Usage: python iter149_inspect.py [cleanup]
import sys
import requests

BASE = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20).json()
tok = d["sessionToken"]
uid = (d.get("user") or d)["id"]
H = {"Authorization": f"Bearer {tok}"}
s = requests.get(f"{API}/sync", headers=H, timeout=60).json()
bh = [b for b in s.get("driver_bhattas", []) if (b.get("note") or "").startswith("TEST_notif") and not b.get("deleted")]
for b in bh:
    print("BHATTA", b["id"], b["amount"], b["date"], b.get("vehicleId"), b.get("vehicleNumber"), b.get("driverId"))
ns = [n for n in s.get("system_notifications", []) if n.get("kind") == "driver_expense_added" and not n.get("deleted")]
for n in ns:
    print("NOTIF", n["id"], repr(n["title"]), repr(n["body"]), n.get("href"), "read" if uid in (n.get("readBy") or []) else "unread")
unread = [n for n in s.get("system_notifications", []) if not n.get("deleted") and (n.get("adminId") == uid) and (not n.get("targetRole") or n.get("targetRole") == "admin") and uid not in (n.get("readBy") or []) and uid not in (n.get("excludeUserIds") or [])]
print("RAVI_UNREAD_TOTAL", len(unread))
if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    for b in bh:
        print("del bhatta", requests.delete(f"{API}/driver_bhattas/{b['id']}", headers=H, timeout=20).status_code)
        print("del notif", requests.delete(f"{API}/system_notifications/bhatta-{b['id']}", headers=H, timeout=20).status_code)
