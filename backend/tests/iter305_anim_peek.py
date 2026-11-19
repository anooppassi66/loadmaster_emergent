# Iter 305: read-only peek of TEST_ trips created for add/delete animation tests (Ravi tenant)
import os
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
q = {"$or": [{k: {"$regex": "TEST_Anim"}} for k in ("siteLandmark", "siteLocation", "site", "notes")]}
for t in db.trips.find(q):
    print("TRIP", t.get("id"), "status=", t.get("status"), "deleted=", t.get("deleted"), "cust=", t.get("customerId"),
          "site=", t.get("siteLandmark"), "dc=", t.get("dcNo") or t.get("dcNumber"), "date=", t.get("date"))
