# Inspect pending admins + billing orders state (read-only)
import asyncio, os
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv
load_dotenv("/app/backend/.env")


async def main():
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    async for u in db.users.find({"role": "admin", "status": "pending"}, {"_id": 0, "id": 1, "name": 1, "phone": 1, "requestedPlan": 1, "gmailVerified": 1}):
        print("PENDING", u)
        async for o in db.billing_orders.find({"userId": u["id"]}, {"_id": 0, "id": 1, "status": 1, "linkId": 1, "kind": 1, "createdAt": 1}):
            print("   ORDER", o)
    print("total users", await db.users.count_documents({}))
    print("TEST_ users", await db.users.count_documents({"name": {"$regex": "^TEST_"}}))
    p = await db.subscription_plans.find({}, {"_id": 0, "key": 1, "price": 1, "businessType": 1, "enabled": 1}).to_list(50)
    print("plans", p)

asyncio.run(main())
