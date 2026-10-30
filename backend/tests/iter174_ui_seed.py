# Iteration 174 UI helpers: TEST_ admins for Upgrade card / biz type lock UI. usage: setup | cleanup
import os
import sys
from datetime import datetime, timedelta, timezone

import bcrypt
from pymongo import MongoClient

sys.path.insert(0, os.path.dirname(__file__))
from test_iter174_business_upgrade import default_perms  # noqa: E402

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
# phone -> (businessType, price, days, needsBusinessSetup)
USERS = {
    "7174000001": ("vehicle_owner", 1000.0, 180, False),     # eligible
    "7174000002": ("material_supplier", 0.0, 30, False),     # trial
    "7174000003": ("both", 2499.0, 180, False),              # already upgraded
    "7174000004": ("material_supplier", 2499.0, 180, True),  # pricing + business setup lock
}
cmd = sys.argv[1]
if cmd == "setup":
    now = datetime.now(timezone.utc)
    for ph, (bt, price, days, setup) in USERS.items():
        db.users.delete_one({"phoneNorm": ph})
        uid = f"TEST_ui174_{ph}"
        db.users.insert_one({
            "id": uid, "name": f"TEST_UI {bt}", "phone": ph, "phoneNorm": ph, "role": "admin", "status": "active",
            "pinHash": bcrypt.hashpw(b"4321", bcrypt.gensalt(rounds=10)).decode(), "businessName": f"TEST_UI Biz {ph[-1]}",
            "businessType": bt, "permissions": default_perms(bt), "needsBusinessSetup": setup,
            "subscriptionPlan": f"{bt}_six_months", "subscriptionPlanName": "6 Months",
            "subscriptionPrice": price, "subscriptionDays": days,
            "subscriptionStartAt": (now - timedelta(days=days // 2)).isoformat(),
            "subscriptionExpiresAt": (now + timedelta(days=days // 2) - timedelta(hours=1)).isoformat(),
            "createdAt": now.isoformat(), "disabled": False})
        print("created", ph, uid)
elif cmd == "cleanup":
    for ph in USERS:
        u = db.users.find_one({"phoneNorm": ph})
        if u:
            for c in ("subscription_history", "billing_orders", "signin_events", "trial_registry"):
                db[c].delete_many({"userId": u["id"]})
            db.sessions.delete_many({"uid": u["id"]})
            db.business_settings.delete_one({"_id": u["id"]})
            db.users.delete_one({"id": u["id"]})
    print("cleaned")
