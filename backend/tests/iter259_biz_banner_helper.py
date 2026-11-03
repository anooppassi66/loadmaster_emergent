# Iter 259 helper: inspect business_settings vs owner businessName, mint/cleanup test sessions
import asyncio, sys, hashlib, secrets, os, json
from datetime import datetime, timezone, timedelta
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


async def inspect(phones):
    for ph in phones:
        u = await db.users.find_one({"phone": {"$regex": ph}}, {"_id": 0, "id": 1, "name": 1, "role": 1, "businessName": 1, "businessType": 1, "status": 1, "disabled": 1})
        print("USER", ph, u)
        if u:
            s = await db.business_settings.find_one({"_id": u["id"]}, {"businessName": 1, "address": 1, "gstin": 1, "gstRegistered": 1, "updatedAt": 1})
            print("  SETTINGS", s)


async def mint(phone):
    u = await db.users.find_one({"phone": {"$regex": phone}}, {"_id": 0, "id": 1})
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    await db.sessions.insert_one({"tokenHash": hashlib.sha256(raw.encode()).hexdigest(), "uid": u["id"], "createdAt": now, "expiresAt": now + timedelta(hours=3), "iter259test": True})
    print(json.dumps({"uid": u["id"], "token": raw}))


async def cleanup():
    r = await db.sessions.delete_many({"iter259test": True})
    print("deleted test sessions", r.deleted_count)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "inspect":
        asyncio.run(inspect(sys.argv[2:]))
    elif cmd == "mint":
        asyncio.run(mint(sys.argv[2]))
    elif cmd == "cleanup":
        asyncio.run(cleanup())
