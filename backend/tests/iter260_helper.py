# Iter 260 helper: business_settings existence/orphan checks + test session minting
import asyncio, sys, hashlib, secrets, os, json
from datetime import datetime, timezone, timedelta
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


async def exists(uid):
    d = await db.business_settings.find_one({"_id": uid}, {"_id": 1})
    print(json.dumps({"exists": bool(d)}))


async def orphans():
    ids = set(await db.users.distinct("id"))
    out = [d["_id"] async for d in db.business_settings.find({}, {"_id": 1}) if d["_id"] != "singleton" and d["_id"] not in ids]
    total = await db.business_settings.count_documents({})
    print(json.dumps({"orphans": out, "total": total}))


async def mint(phone):
    u = await db.users.find_one({"phone": {"$regex": phone}}, {"_id": 0, "id": 1})
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    await db.sessions.insert_one({"tokenHash": hashlib.sha256(raw.encode()).hexdigest(), "uid": u["id"], "createdAt": now, "expiresAt": now + timedelta(hours=3), "iter260test": True})
    print(json.dumps({"uid": u["id"], "token": raw}))


async def cleanup():
    r = await db.sessions.delete_many({"iter260test": True})
    print("deleted test sessions", r.deleted_count)


if __name__ == "__main__":
    cmd = sys.argv[1]
    fn = {"exists": exists, "orphans": orphans, "mint": mint, "cleanup": cleanup}[cmd]
    asyncio.run(fn(*sys.argv[2:]))
