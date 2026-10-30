# Iteration 171 UI helpers: seed OTP loop for UI registrations, create a pending (no plan) admin, cleanup.
# usage: python iter171_ui_seed.py loop <gmail> | pending | cleanup
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import requests
from pymongo import MongoClient

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
UI_PHONES = ["7088123401", "7088123402"]
UI_GMAILS = ["delivered+test_ui71a@resend.dev", "delivered+test_ui71b@resend.dev"]


def seed_code(gmail):
    db.otp_codes.update_one({"_id": gmail.lower()}, {"$set": {
        "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)


cmd = sys.argv[1]
if cmd == "loop":
    end = time.time() + 600
    while time.time() < end:
        seed_code(sys.argv[2])
        time.sleep(0.4)
elif cmd == "pending":
    g = UI_GMAILS[1]
    seed_code(g)
    print(requests.post(f"{API}/auth/register/verify-otp", json={"gmail": g, "code": "123456"}).status_code)
    r = requests.post(f"{API}/users", json={"name": "TEST_Bala Murugan", "phone": UI_PHONES[1], "pin": "5678",
                                            "role": "admin", "status": "pending", "gmail": g,
                                            "businessName": "TEST_UI Bala Transports 71b", "businessType": "both"})
    print(r.status_code, r.text[:200])
elif cmd == "cleanup":
    for ph, g in zip(UI_PHONES, UI_GMAILS):
        u = db.users.find_one({"phoneNorm": ph})
        if u:
            for c in ("trial_registry", "subscription_history", "billing_orders", "signin_events"):
                db[c].delete_many({"userId": u["id"]})
            db.sessions.delete_many({"userId": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": ph}, {"gmail": g.lower()}]})
        db.otp_codes.delete_one({"_id": g.lower()})
        db.otp_verified.delete_one({"_id": g.lower()})
    print("cleaned")
