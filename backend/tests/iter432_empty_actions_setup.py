# Iteration 432: create TEST customer + TEST supplier (no data) under Ravi for empty-state action buttons; `delete` arg cleans up
import json, uuid, requests, sys
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]

s = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
sj = s.json()
tok = sj.get("sessionToken")
uid = (sj.get("user") or {}).get("id") or sj.get("id")
A = {"Authorization": f"Bearer {tok}"}
if len(sys.argv) > 1 and sys.argv[1] == "delete":
    d = json.load(open("/tmp/iter432.json"))
    for k in ("cust", "sup"):
        r = requests.delete(f"{API}/customers/{d[k]}", headers=A)
        print("delete", k, r.status_code, r.text[:120])
    sys.exit()
tag = uuid.uuid4().hex[:6]
c = requests.post(f"{API}/customers", json={"name": f"TEST_EmptyCust_{tag}", "phone": "7" + str(uuid.uuid4().int)[:9], "adminId": uid}, headers=A)
print("cust", c.status_code, c.text[:200])
sp = requests.post(f"{API}/customers", json={"name": f"TEST_EmptySup_{tag}", "phone": "7" + str(uuid.uuid4().int)[:9], "adminId": uid, "partyType": "supplier"}, headers=A)
print("sup", sp.status_code, sp.text[:200])
sdoc = db.customers.find_one({"id": sp.json().get("id")}, {"_id": 0, "partyType": 1, "name": 1})
print("sup doc", sdoc)
# busy supplier: one with purchases or payments
busy_sup = None
for coll in ("supplier_purchases", "supplier_payments"):
    if coll in db.list_collection_names():
        x = db[coll].find_one({"adminId": uid, "deleted": {"$ne": True}}, {"supplierId": 1})
        if x:
            busy_sup = x.get("supplierId"); break
print("collections", [n for n in db.list_collection_names() if "suppl" in n.lower()])
json.dump({"cust": c.json().get("id"), "sup": sp.json().get("id"), "busy_cust": "mvlxy911-bn785vg", "busy_sup": busy_sup}, open("/tmp/iter432.json", "w"))
print(open("/tmp/iter432.json").read())
