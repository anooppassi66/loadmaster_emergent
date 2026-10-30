# Iteration 173 UI helpers: seed pending TEST_ users (fresh / trial-used / trial-activated for business setup) + cleanup.
# usage: python iter173_ui_seed.py setup | show | cleanup
import os
import sys
from datetime import datetime, timedelta, timezone

import requests
from pymongo import MongoClient

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
USERS = [  # phone, gmail, business, type
    ("7088173501", "delivered+test_ui73a@resend.dev", "TEST_UI73 Fresh Biz", "vehicle_owner"),
    ("7088173502", "delivered+test_ui73b@resend.dev", "TEST_UI73 Used Biz", "vehicle_owner"),
    ("7088173503", "delivered+test_ui73c@resend.dev", "TEST_UI73 Setup Biz", "vehicle_owner"),
]


def mk(phone, gmail, biz, bt):
    db.otp_codes.update_one({"_id": gmail}, {"$set": {
        "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)
    assert requests.post(f"{API}/auth/register/verify-otp", json={"gmail": gmail, "code": "123456"}).status_code == 200
    r = requests.post(f"{API}/users", json={"name": "TEST_UI Owner", "phone": phone, "pin": "4321", "role": "admin",
                                            "status": "pending", "gmail": gmail, "businessName": biz, "businessType": bt})
    print(phone, r.status_code)


cmd = sys.argv[1]
if cmd == "setup":
    for u in USERS:
        mk(*u)
    db.trial_registry.insert_one({"id": "TEST_ui73b", "userId": "TEST_x", "phone": USERS[1][0], "gmail": None,
                                  "business": None, "at": datetime.now(timezone.utc).isoformat()})
    r = requests.post(f"{API}/billing/register-select", json={"phone": USERS[2][0], "pin": "4321", "plan": "vehicle_owner_trial"})
    print("C trial", r.status_code, r.json().get("status"))
elif cmd == "show":
    for ph, *_ in USERS:
        u = db.users.find_one({"phoneNorm": ph}, {"_id": 0, "id": 1, "status": 1, "needsBusinessSetup": 1, "businessName": 1})
        bs = db.business_settings.find_one({"_id": (u or {}).get("id")}, {"_id": 0, "businessName": 1, "address": 1, "gstin": 1})
        print(ph, u, bs)
elif cmd == "cleanup":
    for ph, g, *_ in USERS:
        u = db.users.find_one({"phoneNorm": ph})
        if u:
            for c in ("trial_registry", "subscription_history", "billing_orders", "signin_events", "sessions"):
                db[c].delete_many({"userId": u["id"]})
            db.business_settings.delete_one({"_id": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": ph}, {"gmail": g}]})
        db.otp_codes.delete_one({"_id": g})
        db.otp_verified.delete_one({"_id": g})
    db.trial_registry.delete_many({"id": "TEST_ui73b"})
    print("cleaned")
