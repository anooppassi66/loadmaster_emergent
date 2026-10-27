# Iteration 101 helper: inspect / mutate TEST_ trips. usage: python iter101_db.py list|set <id> <status>|cleanup
import json, sys
from pymongo import MongoClient

env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
d = json.load(open("/tmp/iter101.json"))
cmd = sys.argv[1]
if cmd == "list":
    for t in db.trips.find({"adminId": d["admin"]["id"]}, {"_id": 0}):
        print({k: t.get(k) for k in ["id", "status", "isDraft", "published", "customerName", "materialName", "siteLocation",
                                      "vehicleId", "driverId", "loadingPointId", "dcNo", "createdBy", "purchaseQty", "saleQty"]})
elif cmd == "set":
    print(db.trips.update_one({"id": sys.argv[2]}, {"$set": {"status": sys.argv[3]}}).modified_count)
elif cmd == "raw":
    print(db.trips.find_one({"id": sys.argv[2]}, {"_id": 0}))
elif cmd == "cleanup":
    aid, sid = d["admin"]["id"], d["sup"]["id"]
    print("trips", db.trips.delete_many({"adminId": aid}).deleted_count)
    print("cust", db.customers.delete_many({"id": d["cust"]}).deleted_count)
    print("mat", db.materials.delete_many({"id": d["mat"]}).deleted_count)
    for c in ["notifications", "signin_events", "sessions", "trusted_devices"]:
        try:
            print(c, db[c].delete_many({"$or": [{"userId": {"$in": [aid, sid]}}, {"adminId": aid}]}).deleted_count)
        except Exception as e:
            print(c, e)
    print("users", db.users.delete_many({"id": {"$in": [aid, sid]}}).deleted_count)
