# Seed/cleanup a TEST_ credit note (no customerId) for Task this month — Home CN chip UI test
import os,sys,asyncio
from datetime import datetime,timezone
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
async def m(mode):
    db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
    if mode=="seed":
        now=datetime.now(timezone.utc).isoformat()
        await db.credit_notes.delete_many({"id":{"$regex":"^TEST_cn199"}})
        await db.credit_notes.insert_many([
          {"id":"TEST_cn199a","adminId":"mvrlsc83-iyunfoj","number":"CN-T199A","date":now[:10],"invoiceId":"inv-mvxgdxok",
           "customerId":"mvrmisuh-s4hskzg","billToName":"Ramya Krishnan Krishna","status":"active","total":1500.0,"subTotal":1500.0,"items":[],"createdAt":now,"updatedAt":now},
          {"id":"TEST_cn199b","adminId":"mvrlsc83-iyunfoj","number":"CN-T199B","date":now[:10],"invoiceId":"mvwqp252-orpks3m",
           "billToName":"TEST199 NoCust","status":"active","total":1000.0,"subTotal":1000.0,"items":[],"createdAt":now,"updatedAt":now}])
        print("seeded")
    else:
        r=await db.credit_notes.delete_many({"id":{"$regex":"^TEST_cn199"}}); print("deleted",r.deleted_count)
asyncio.run(m(sys.argv[1]))
