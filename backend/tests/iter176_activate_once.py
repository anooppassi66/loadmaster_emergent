# Iter176: direct check that _activate_order_once activates a PENDING admin exactly once
# and that the pending-admins list then excludes it. TEST_ data only; cleaned up.
import asyncio
import os
import sys
import uuid

sys.path.insert(0, "/app/backend")
import server  # noqa: E402


async def main():
    db = server.db
    uid = f"TEST_actonce_{uuid.uuid4().hex[:6]}"
    oid = f"TEST_ord_{uuid.uuid4().hex[:8]}"
    await db.users.insert_one({"id": uid, "name": "TEST_ActOnce", "phone": "8000011122", "role": "admin",
                               "status": "pending", "businessType": "both", "requestedPlan": "six_months",
                               "gmailVerified": True, "disabled": False})
    await db.billing_orders.insert_one({"id": oid, "userId": uid, "status": "created", "linkId": "plink_TESTFAKEx",
                                        "plan": "six_months", "planName": "6 Months", "price": 2499.0,
                                        "amountPaise": 249900, "days": 180, "createdAt": server.now_iso()})
    try:
        r1 = await server._activate_order_once(oid, "pay_TEST1")
        r2 = await server._activate_order_once(oid, "pay_TEST2")
        u = await db.users.find_one({"id": uid})
        hist = await db.subscription_history.count_documents({"userId": uid})
        print("order status", r1["status"], r2["status"], "paymentId", r2.get("paymentId"))
        print("user status", u.get("status"), "plan", u.get("subscriptionPlan"), "history rows", hist)
        sa = await db.users.find_one({"id": "s1"})
        res = await server.pending_admins(sa)
        print("in pending list:", any(x["id"] == uid for x in res["items"]))
        assert u["status"] == "active" and hist == 1 and r2.get("paymentId") == "pay_TEST1"
        print("PASS activate-once")
    finally:
        await db.users.delete_one({"id": uid})
        await db.billing_orders.delete_one({"id": oid})
        await db.subscription_history.delete_many({"userId": uid})

asyncio.run(main())
