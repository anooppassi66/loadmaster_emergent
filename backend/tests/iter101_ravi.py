# Iteration 101 helper: insert / remove TEST_ Ravi (vehicle owner) trips for trip-overview regression. usage: add|del
import sys, copy
from pymongo import MongoClient
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
ravi = db.users.find_one({"phone": "9666505054"}, {"_id": 0, "id": 1})["id"]
if sys.argv[1] == "add":
    src = db.trips.find_one({"id": "test101-loading"}, {"_id": 0})
    for st in ["new", "loading", "completed"]:
        t = copy.deepcopy(src); t.update({"id": f"test101-ravi-{st}", "status": st, "adminId": ravi, "customerName": f"TEST_RaviCust_{st}"})
        db.trips.insert_one(t)
    print("added")
else:
    print(db.trips.delete_many({"id": {"$regex": "^test101-ravi-"}}).deleted_count)
