# Iteration 102 helper: create pending paid admin + payment link (setup) / poll + verify (check) / cleanup
import json
import random
import sys
import time

import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


API = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
ST = "/tmp/iter102_pay.json"
cmd = sys.argv[1]

if cmd == "setup":
    phone = f"9333{int(time.time()) % 1000000:06d}"
    pin = f"{random.randint(1000, 9999)}"
    r = requests.post(f"{API}/users", json={
        "name": "TEST_PayFlow", "role": "admin", "status": "pending", "phone": phone,
        "gmail": f"testpay{phone}@gmail.com", "pin": pin, "businessName": "TEST PayFlow Biz",
        "businessType": "vehicle_owner", "requestedPlan": "vehicle_owner_six_months"})
    print(r.status_code, r.json().get("status"))
    l = requests.post(f"{API}/billing/register-link", json={"phone": phone, "pin": pin}, timeout=30).json()
    print(l)
    json.dump({"phone": phone, "pin": pin, **l}, open(ST, "w"))
elif cmd == "check":
    s = json.load(open(ST))
    for i in range(3):
        r = requests.get(f"{API}/billing/register-status/{s['orderId']}", timeout=30)
        print("poll", i, r.status_code, r.json())
    u = db.users.find_one({"phoneNorm": s["phone"]}, {"_id": 0, "status": 1, "subscriptionStartAt": 1,
                                                      "subscriptionExpiresAt": 1, "subscriptionPlan": 1, "subscriptionDays": 1})
    print("user", u)
    h = list(db.subscription_history.find({"orderId": s["orderId"]}, {"_id": 0}))
    print("history rows", len(h), h)
    print("order", db.billing_orders.find_one({"id": s["orderId"]}, {"_id": 0}))
    si = requests.post(f"{API}/signin", json={"phone": s["phone"], "pin": s["pin"]}, timeout=20)
    print("signin", si.status_code, bool(si.json().get("sessionToken")))
    # paid order cannot get a new link (already active)
    print("relink", requests.post(f"{API}/billing/register-link", json={"phone": s["phone"], "pin": s["pin"]}).status_code)
elif cmd == "cleanup":
    ids = [u["id"] for u in db.users.find({"$or": [{"name": {"$regex": "^TEST_Pay"}}, {"businessName": {"$regex": "^TEST Pay"}}, {"name": {"$regex": "^TEST_RegPay"}}]})]
    print("cleanup", len(ids))
    for c in ("billing_orders", "subscription_history", "trial_registry"):
        db[c].delete_many({"userId": {"$in": ids}})
    db.business_settings.delete_many({"_id": {"$in": ids}})
    db.sessions.delete_many({"userId": {"$in": ids}})
    db.otp_codes.delete_many({"_id": {"$regex": "it102"}})
    db.otp_verified.delete_many({"_id": {"$regex": "it102"}})
    db.users.delete_many({"id": {"$in": ids}})
