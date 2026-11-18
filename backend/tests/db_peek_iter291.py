# Iter 291: read-only DB peek for draft-invoice delete test (Task tenant)
import os, sys
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
mode = sys.argv[1] if len(sys.argv) > 1 else "cust"
if mode == "cust":
    for c in db.customers.find({"name": {"$regex": "priyanka", "$options": "i"}, "deleted": {"$ne": True}}):
        print("CUST", c.get("id"), c.get("name"), c.get("gstin"), c.get("adminId") or c.get("ownerId"))
        for t in db.trips.find({"customerId": c["id"], "deleted": {"$ne": True}}):
            print("  TRIP", t["id"], t.get("status"), t.get("date"), t.get("invoicedInInvoiceId"), t.get("amount") or t.get("total"))
        for q in db.quotes.find({"customerId": c["id"], "deleted": {"$ne": True}}):
            print("  QUOTE", q["id"], q.get("documentType"), q.get("status"), q.get("number"), q.get("pendingTripIds"))
elif mode == "trip":
    for tid in sys.argv[2:]:
        t = db.trips.find_one({"id": tid})
        print("TRIP", tid, "exists" if t else "MISSING", t and t.get("deleted"), t and t.get("invoicedInInvoiceId"), t and t.get("status"))
elif mode == "quote":
    for qid in sys.argv[2:]:
        q = db.quotes.find_one({"id": qid})
        print("QUOTE", qid, q and q.get("deleted"), q and q.get("status"), q and q.get("pendingTripIds"))
elif mode == "drafts":
    for q in db.quotes.find({"documentType": "invoice", "status": "draft", "deleted": {"$ne": True}}):
        print("DRAFT", q["id"], q.get("customerId"), q.get("customerName"), q.get("pendingTripIds"), q.get("createdAt"))
