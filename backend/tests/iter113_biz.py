# Helper for iteration 113: get/clear/restore Ravi's business settings (address/gstin)
import json, os, sys, requests

BASE = os.environ.get("EXPO_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0].strip().strip('"')
API = BASE.rstrip("/") + "/api"
BACKUP = "/tmp/ravi_biz_backup.json"

r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
r.raise_for_status()
d = r.json()
tok = d.get("token") or d.get("sessionToken")
user = d.get("user") or d
aid = user.get("id")
H = {"Authorization": f"Bearer {tok}"}
cmd = sys.argv[1] if len(sys.argv) > 1 else "get"
if cmd == "get":
    s = requests.get(f"{API}/business-settings", params={"adminId": aid}, headers=H).json()
    print(aid, {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
elif cmd == "backup":
    s = requests.get(f"{API}/business-settings", params={"adminId": aid}, headers=H).json()
    json.dump(s, open(BACKUP, "w"))
    print("backed up", {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
elif cmd == "clear":
    s = requests.patch(f"{API}/business-settings", params={"adminId": aid}, headers=H, json={"address": "", "gstin": ""}).json()
    print("cleared", {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
elif cmd == "restore":
    b = json.load(open(BACKUP))
    s = requests.patch(f"{API}/business-settings", params={"adminId": aid}, headers=H,
                       json={"address": b.get("address", ""), "gstin": b.get("gstin", ""), "gstRegistered": b.get("gstRegistered", True)}).json()
    print("restored", {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
elif cmd == "nameonly":
    s = requests.patch(f"{API}/business-settings", params={"adminId": aid}, headers=H, json={"businessName": "", "address": "TEST_Addr", "gstin": "", "gstRegistered": False}).json()
    print("nameonly", {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
elif cmd == "final":
    s = requests.patch(f"{API}/business-settings", params={"adminId": aid}, headers=H, json={"businessName": "Prasara Aggregates", "address": "", "gstin": "", "gstRegistered": True}).json()
    print("final", {k: s.get(k) for k in ["businessName", "address", "gstin", "gstRegistered"]})
