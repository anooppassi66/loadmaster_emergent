# Iteration 180 helper: seed/remove a cached GST lookup (APISERVER_KEY missing in preview env) so the UI Fetch can be tested
import os, sys
from datetime import datetime, timezone
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
G = "36CBWPA2030B1Z6"
if "--clean" in sys.argv:
    print("removed", db.gst_lookups.delete_many({"gstin": G, "testSeed": True}).deleted_count)
else:
    print("existing", db.gst_lookups.find_one({"gstin": G}, {"_id": 0}))
    db.gst_lookups.update_one({"gstin": G}, {"$set": {"gstin": G, "testSeed": True, "fetchedAt": datetime.now(timezone.utc),
        "result": {"gstin": G, "legalName": "TEST LEGAL TWINS ENTERPRISES", "tradeName": "TEST TWINS TRADE",
                   "address": "TEST Address, Hyderabad, Telangana", "status": "Active", "stateCode": "36"}}}, upsert=True)
    print("seeded")
