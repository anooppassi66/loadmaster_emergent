# Iter248: find Task tenant trips with/without slip, POD, royalty photos (read-only)
import os, asyncio
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")

async def main():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    cols = await db.list_collection_names()
    print([c for c in cols if "trip" in c.lower()])
    q = {"$or": [{"tenantId": "mvrlsc83-iyunfoj"}, {"ownerId": "mvrlsc83-iyunfoj"}, {"adminId": "mvrlsc83-iyunfoj"}]}
    sample = await db.trips.find_one(q)
    if sample:
        print("keys:", list(sample.keys()))
    def has(f):
        return {f: {"$nin": [None, ""], "$exists": True}}
    for label, extra in [
        ("slip+pod", {**has("billPhoto"), **has("podPhoto")}),
        ("slip+pod+royalty", {**has("billPhoto"), **has("podPhoto"), **has("royaltyPhoto")}),
        ("noslip", {"$or": [{"billPhoto": None}, {"billPhoto": ""}, {"billPhoto": {"$exists": False}}]}),
    ]:
        docs = await db.trips.find({"$and": [q, extra]}, {"id": 1, "dcNo": 1, "status": 1, "date": 1, "customerName": 1, "vehicleNumber": 1, "deleted": 1, "_id": 0}).sort("date", -1).to_list(5)
        print(label, docs)
    print("total", await db.trips.count_documents(q))

asyncio.run(main())

async def dist():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    docs = await db.trips.find({"adminId": "mvrlsc83-iyunfoj", "deleted": {"$ne": True}, "distanceKm": {"$gt": 0}}, {"_id":0,"id":1,"date":1,"distanceKm":1,"billType":1,"status":1,"billPhoto":{"$cond":[{"$ifNull":["$billPhoto",False]},1,0]}}).to_list(10)
    print("dist trips", docs)
asyncio.run(dist())
