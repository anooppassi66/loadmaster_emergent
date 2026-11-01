# Seed/cleanup 2 TEST_ credit notes for Task this month with configurable totals — Home CN chip UI retest
# usage: python iter200_home_cn_seed.py seed <totalA> <totalB> | clean
import os, sys, asyncio
from datetime import datetime, timezone
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')


async def m(mode):
    db = AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    await db.credit_notes.delete_many({"id": {"$regex": "^TEST_cn200"}})
    if mode == "seed":
        a, b = float(sys.argv[2]), float(sys.argv[3])
        now = datetime.now(timezone.utc).isoformat()
        await db.credit_notes.insert_many([
            {"id": "TEST_cn200a", "adminId": "mvrlsc83-iyunfoj", "number": "CN-T200A", "date": now[:10], "invoiceId": "inv-mvxgdxok",
             "customerId": "mvrmisuh-s4hskzg", "billToName": "Ramya Krishnan Krishna", "status": "active", "total": a, "subTotal": a, "items": [], "createdAt": now, "updatedAt": now},
            {"id": "TEST_cn200b", "adminId": "mvrlsc83-iyunfoj", "number": "CN-T200B", "date": now[:10], "invoiceId": "mvwqp252-orpks3m",
             "billToName": "TEST200 NoCust", "status": "active", "total": b, "subTotal": b, "items": [], "createdAt": now, "updatedAt": now}])
        print("seeded", a, b)
    else:
        print("cleaned")

asyncio.run(m(sys.argv[1]))
