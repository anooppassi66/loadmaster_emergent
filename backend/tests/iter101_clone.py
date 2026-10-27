# Iteration 101 helper: clone the TEST_ MS trip into new/loading/completed copies for supplier trip-overview button checks
import json, copy
from pymongo import MongoClient
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
d = json.load(open("/tmp/iter101.json"))
src = db.trips.find_one({"adminId": d["admin"]["id"]}, {"_id": 0})
out = {}
for st in ["new", "loading", "completed"]:
    t = copy.deepcopy(src); t["id"] = f"test101-{st}"; t["status"] = st
    t["purchaseQuantity"] = None if st == "new" else 10
    db.trips.insert_one(t); out[st] = t["id"]
print(out)
