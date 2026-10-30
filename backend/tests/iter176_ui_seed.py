# Iter176 UI seed: TEST_ pending admins for each pendingReason. Usage: seed | flip | clean
import asyncio
import os
import sys

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv("/app/backend/.env")
IDS = {"pnc": "TEST_ui_pnc", "fail": "TEST_ui_fail", "appr": "TEST_ui_appr", "stale": "TEST_ui_stale"}


def u(uid, name, phone, **kw):
    d = {"id": uid, "name": name, "phone": phone, "role": "admin", "status": "pending", "disabled": False,
         "businessType": "both", "createdAt": "2026-01-05T00:00:00+00:00", "updatedAt": "2026-01-05T00:00:00+00:00",
         "permissions": {}}
    d.update(kw)
    return d


async def main(cmd):
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    ids = list(IDS.values())
    if cmd in ("clean", "seed"):
        await db.users.delete_many({"id": {"$in": ids}})
        await db.billing_orders.delete_many({"userId": {"$in": ids}})
        await db.subscription_history.delete_many({"userId": {"$in": ids}})
    if cmd == "seed":
        await db.users.insert_many([
            u(IDS["pnc"], "TEST_PlanNotChosen", "8100000001", gmailVerified=True, gmail="t1@resend.dev"),
            u(IDS["fail"], "TEST_PayFailed", "8100000002", gmailVerified=True, requestedPlan="six_months",
              requestedPlanName="6 Months"),
            u(IDS["appr"], "TEST_NeedsApproval", "8100000003"),
            u(IDS["stale"], "TEST_StalePaid", "8100000004", gmailVerified=True),
        ])
        await db.billing_orders.insert_one({"id": "TEST_ui_ord1", "userId": IDS["fail"], "status": "cancelled",
                                            "linkId": "plink_TESTFAKEui", "plan": "six_months",
                                            "createdAt": "2026-01-05T00:00:00+00:00"})
    if cmd == "flip":
        # simulate the stale admin having paid → active on server only
        await db.users.update_one({"id": IDS["stale"]}, {"$set": {"status": "active", "updatedAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()}})
    print(cmd, "done")

asyncio.run(main(sys.argv[1]))
