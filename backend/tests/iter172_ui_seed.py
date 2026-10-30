# Iteration 172 UI helpers: OTP seed loop for UI registrations + cleanup of the UI test accounts.
# usage: python iter172_ui_seed.py loop <gmail> | cleanup | show
import os
import sys
import time
from datetime import datetime, timedelta, timezone

from pymongo import MongoClient

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
UI_PHONES = ["7088123501", "7088123502"]
UI_GMAILS = ["delivered+test_ui72a@resend.dev", "delivered+test_ui72b@resend.dev"]

cmd = sys.argv[1]
if cmd == "loop":
    end = time.time() + 900
    while time.time() < end:
        db.otp_codes.update_one({"_id": sys.argv[2].lower()}, {"$set": {
            "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)
        time.sleep(0.4)
elif cmd == "show":
    for ph in UI_PHONES:
        u = db.users.find_one({"phoneNorm": ph}, {"_id": 0, "id": 1, "status": 1, "needsBusinessSetup": 1,
                                                  "businessType": 1, "businessName": 1, "name": 1})
        bs = db.business_settings.find_one({"_id": (u or {}).get("id")}, {"_id": 0, "businessName": 1, "address": 1, "gstin": 1, "email": 1, "phone": 1})
        print(ph, u, bs)
elif cmd == "cleanup":
    for ph, g in zip(UI_PHONES, UI_GMAILS):
        u = db.users.find_one({"phoneNorm": ph})
        if u:
            for c in ("trial_registry", "subscription_history", "billing_orders", "signin_events"):
                db[c].delete_many({"userId": u["id"]})
            db.sessions.delete_many({"userId": u["id"]})
            db.business_settings.delete_one({"_id": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": ph}, {"gmail": g.lower()}]})
        db.otp_codes.delete_one({"_id": g.lower()})
        db.otp_verified.delete_one({"_id": g.lower()})
    print("cleaned")
