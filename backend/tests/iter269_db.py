# Iter 269 helper: inspect TEST_ trips (deleted status) + DC 42 loading point + counts
import os, asyncio, json
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")


async def main():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    test = await db.trips.find({"siteLandmark": {"$regex": "^TEST_"}}, {"_id": 0, "id": 1, "adminId": 1, "deleted": 1, "siteLandmark": 1}).to_list(100)
    adm = "mvrlsc83-iyunfoj"
    tot = await db.trips.count_documents({"adminId": adm, "deleted": {"$ne": True}})
    withlp = await db.trips.count_documents({"adminId": adm, "deleted": {"$ne": True}, "loadingPointName": {"$nin": [None, ""]}})
    withlpid = await db.trips.count_documents({"adminId": adm, "deleted": {"$ne": True}, "loadingPointId": {"$nin": [None, ""]}})
    dc42 = await db.trips.find({"adminId": adm, "dcNo": {"$in": ["42", "042", "DC-42"]}}, {"_id": 0, "id": 1, "dcNo": 1, "loadingPointId": 1, "loadingPointName": 1, "siteLandmark": 1, "deleted": 1}).to_list(10)
    lps = await db.loading_points.find({"adminId": adm, "deleted": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1}).to_list(50)
    samples = await db.trips.find({"adminId": adm, "deleted": {"$ne": True}, "loadingPointName": {"$nin": [None, ""]}}, {"_id": 0, "id": 1, "dcNo": 1, "loadingPointName": 1, "siteLandmark": 1, "date": 1}).to_list(20)
    print(json.dumps({"test": test, "tot": tot, "withlp": withlp, "withlpid": withlpid, "dc42": dc42, "lps": lps, "samples": samples}, default=str, indent=1))

asyncio.run(main())
