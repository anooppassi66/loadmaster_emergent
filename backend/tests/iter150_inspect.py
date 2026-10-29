# Iteration 150 helper: print tenant vehicles, Sand's pending bhattas and live bhatta-* notifications
import requests, sys
API = [l.split("=",1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/") + "/api"
tok = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}).json()["sessionToken"]
s = requests.get(f"{API}/sync", headers={"Authorization": f"Bearer {tok}"}).json()
veh = [v for v in s["vehicles"] if not v.get("deleted")]
print("vehicles", len(veh), [(v["id"], v["number"]) for v in veh])
sand = requests.post(f"{API}/signin", json={"phone": "9000000017", "pin": "9017"}).json()
did = sand["user"]["driverId"] if "user" in sand else sand["driverId"]
print("driverId", did)
bh = [b for b in s["driver_bhattas"] if b.get("driverId") == did and not b.get("deleted")]
pend = [b for b in bh if b.get("status") != "paid"]
print("pending count", len(pend), "sum", sum(float(b.get("amount") or 0) for b in pend))
print("TEST rows", [(b["id"], b.get("note"), b.get("vehicleNumber"), b.get("deleted")) for b in s["driver_bhattas"] if "TEST" in (b.get("note") or "")][-6:])
ns = [(n["id"], n.get("deleted"), (n.get("body") or "")[:60].replace("\n", " | ")) for n in s["system_notifications"] if n["id"].startswith("bhatta-")]
print("bhatta notifs", ns[-8:])
