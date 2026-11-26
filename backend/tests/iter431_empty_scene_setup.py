# Iteration 431: create TEST customer (no opening) under Ravi for ledger-empty-scene check; find a customer with trips
import json, uuid, requests, sys
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]

s = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
print("signin", s.status_code)
sj = s.json()
tok = sj.get("sessionToken")
uid = (sj.get("user") or {}).get("id") or sj.get("id")
A = {"Authorization": f"Bearer {tok}"}
if len(sys.argv) > 1 and sys.argv[1] == "delete":
    cid = json.load(open("/tmp/iter431.json"))["cust"]
    d = requests.delete(f"{API}/customers/{cid}", headers=A)
    print("delete", d.status_code, d.text[:200])
    print("remaining", db.customers.count_documents({"id": cid}))
    sys.exit()
tag = uuid.uuid4().hex[:6]
c = requests.post(f"{API}/customers", json={"name": f"TEST_Empty_{tag}", "phone": "7" + str(uuid.uuid4().int)[:9], "adminId": uid}, headers=A)
print("cust", c.status_code, c.text[:300])
# customer with trips
trip = db.trips.find_one({"adminId": uid, "customerId": {"$exists": True, "$ne": None}}, {"customerId": 1})
print("trip cust", trip)
json.dump({"cust": c.json().get("id"), "busy": trip and trip.get("customerId"), "uid": uid}, open("/tmp/iter431.json", "w"))
print(open("/tmp/iter431.json").read())
