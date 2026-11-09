# Pending-draft banner (Add Trip) test data helper: create / cleanup TEST_ trips by explicit ids
import sys
from datetime import datetime, timezone
from pymongo import MongoClient
import os

db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
ADMIN = "mvrlsc83-iyunfoj"
ROWS = [
    # id, customerId, customerName, status, dcNo, date, createdAt
    ("TEST_pdb_m1", "mvwgpt0c-agideuu", "Mathru", "draft", "9901", "2026-11-05T12:00:00.000Z", "2026-11-05T10:00:00.000Z"),
    ("TEST_pdb_m2", "mvwgpt0c-agideuu", "Mathru", "draft", "9902", "2026-11-07T12:00:00.000Z", "2026-11-07T10:00:00.000Z"),
    ("TEST_pdb_p1", "mvrmeseh-d01c9a3", "Priyanka", "draft", "9903", "2026-11-06T12:00:00.000Z", "2026-11-06T10:00:00.000Z"),
    ("TEST_pdb_p2", "mvrmeseh-d01c9a3", "Priyanka", "new", "", "2026-11-08T12:00:00.000Z", "2026-11-08T10:00:00.000Z"),
    ("TEST_pdb_t1", "mvw3w5u6-lr6v9h2", "Twins Candeur", "loading", "9904", "2026-11-08T12:00:00.000Z", "2026-11-08T11:00:00.000Z"),
]
IDS = [r[0] for r in ROWS]

if sys.argv[1] == "create":
    now = datetime.now(timezone.utc).isoformat()
    for (i, cid, cname, st, dc, d, ca) in ROWS:
        db.trips.replace_one({"id": i}, {
            "id": i, "adminId": ADMIN, "customerId": cid, "customerName": cname, "status": st,
            "dcNo": dc, "date": d, "createdAt": ca, "updatedAt": now, "materialName": "TEST_Sand",
            "vehicleNumber": "TS09TEST", "quantity": 1, "rate": 100, "amount": 100, "billType": "non_gst",
            "createdByUserId": ADMIN,
        }, upsert=True)
    print("created", IDS)
elif sys.argv[1] == "softdelete":
    now = datetime.now(timezone.utc).isoformat()
    r = db.trips.update_many({"id": {"$in": IDS}}, {"$set": {"deleted": True, "updatedAt": now}})
    print("soft-deleted", r.modified_count)
else:
    r = db.trips.delete_many({"id": {"$in": IDS}})
    print("deleted", r.deleted_count)
