# Iteration 89: subscription expiry enforcement (402 gate), manual extend reason,
# one-free-trial registry, Razorpay billing (keys not configured).
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import pytest
import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')
    return None


BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
SUPER_ID = "s1"
TAG = uuid.uuid4().hex[:6]
ADMIN_ID = f"TEST_adm_{TAG}"
SUP_ID = f"TEST_sup_{TAG}"
ADMIN_PHONE = "90077" + str(int(time.time()))[-5:]
SUP_PHONE = "90088" + str(int(time.time()))[-5:]
CREATED_IDS = [ADMIN_ID, SUP_ID]
CREATED_PHONES = [ADMIN_PHONE, SUP_PHONE]


def H(uid):
    return {"X-User-Id": uid, "Content-Type": "application/json"}


@pytest.fixture(scope="module", autouse=True)
def seed():
    past = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
    ph = bcrypt.hashpw(b"4711", bcrypt.gensalt()).decode()
    db.users.insert_one({
        "id": ADMIN_ID, "name": "TEST_ExpiredAdmin", "phone": ADMIN_PHONE, "phoneNorm": ADMIN_PHONE,
        "role": "admin", "pinHash": ph, "disabled": False, "status": "active",
        "subscriptionPlan": "six_months", "subscriptionExpiresAt": past, "subscriptionAutoDisable": True,
        "gmail": f"test_{TAG}@gmail.com", "businessName": f"TEST Biz {TAG}", "createdAt": past,
    })
    db.users.insert_one({
        "id": SUP_ID, "name": "TEST_Sup", "phone": SUP_PHONE, "phoneNorm": SUP_PHONE, "role": "supervisor",
        "pinHash": ph, "disabled": False, "status": "active", "createdBy": ADMIN_ID, "createdAt": past,
    })
    yield
    ids = list(CREATED_IDS)
    for u in db.users.find({"phoneNorm": {"$in": CREATED_PHONES}}):
        ids.append(u["id"])
    db.users.delete_many({"$or": [{"id": {"$in": ids}}, {"phoneNorm": {"$in": CREATED_PHONES}}]})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.trial_registry.delete_many({"$or": [{"userId": {"$in": ids}}, {"phone": {"$in": CREATED_PHONES}},
                                           {"gmail": {"$regex": TAG}}]})
    db.signin_events.delete_many({"phone": {"$in": CREATED_PHONES}})


# --- 402 gate ---
class TestGate:
    def test_admin_customers_402(self):
        r = requests.get(f"{BASE_URL}/api/customers", headers=H(ADMIN_ID))
        assert r.status_code == 402, r.text
        assert r.json()["code"] == "SUBSCRIPTION_EXPIRED"

    def test_supervisor_customers_402_tenant(self):
        r = requests.get(f"{BASE_URL}/api/customers", headers=H(SUP_ID))
        assert r.status_code == 402, r.text
        assert r.json()["code"] == "TENANT_SUBSCRIPTION_EXPIRED"

    def test_admin_post_blocked(self):
        r = requests.post(f"{BASE_URL}/api/customers", headers=H(ADMIN_ID), json={"name": "TEST_x"})
        assert r.status_code == 402

    def test_me_blocked_flag(self):
        r = requests.get(f"{BASE_URL}/api/me", headers=H(ADMIN_ID))
        assert r.status_code == 200
        assert r.json()["subscriptionBlocked"] == "SUBSCRIPTION_EXPIRED"
        r2 = requests.get(f"{BASE_URL}/api/me", headers=H(SUP_ID))
        assert r2.json()["subscriptionBlocked"] == "TENANT_SUBSCRIPTION_EXPIRED"

    def test_allowlist(self):
        r = requests.get(f"{BASE_URL}/api/subscription-plans", headers=H(ADMIN_ID))
        assert r.status_code == 200 and len(r.json()["plans"]) >= 1
        r = requests.get(f"{BASE_URL}/api/users", headers=H(ADMIN_ID))
        assert r.status_code == 200
        r = requests.get(f"{BASE_URL}/api/billing/config", headers=H(ADMIN_ID))
        assert r.status_code == 200

    def test_signin_allowed(self):
        r = requests.post(f"{BASE_URL}/api/signin", json={"phone": ADMIN_PHONE, "pin": "4711"})
        assert r.status_code == 200, r.text
        assert r.json().get("id") == ADMIN_ID or (r.json().get("user") or {}).get("id") == ADMIN_ID


# --- Billing (keys not configured) ---
class TestBilling:
    def test_config_disabled(self):
        r = requests.get(f"{BASE_URL}/api/billing/config")
        assert r.status_code == 200 and r.json() == {"enabled": False}

    def test_create_link_503(self):
        r = requests.post(f"{BASE_URL}/api/billing/create-link", headers=H(ADMIN_ID), json={"plan": "yearly"})
        assert r.status_code == 503, r.text

    def test_create_link_non_admin_403(self):
        r = requests.post(f"{BASE_URL}/api/billing/create-link", headers=H(SUP_ID), json={"plan": "yearly"})
        assert r.status_code == 403

    def test_webhook_503(self):
        r = requests.post(f"{BASE_URL}/api/billing/webhook", data=b"{}", headers={"Content-Type": "application/json"})
        assert r.status_code == 503


# --- Manual extend with reason ---
class TestExtend:
    def test_extend_without_reason_400(self):
        r = requests.post(f"{BASE_URL}/api/users/{ADMIN_ID}/subscription", headers=H(SUPER_ID),
                          json={"action": "extend", "plan": "six_months"})
        assert r.status_code == 400 and "reason" in r.text.lower()

    def test_renew_without_reason_400(self):
        r = requests.post(f"{BASE_URL}/api/users/{ADMIN_ID}/subscription", headers=H(SUPER_ID),
                          json={"action": "renew", "plan": "six_months", "reason": "   "})
        assert r.status_code == 400

    def test_extend_non_super_403(self):
        r = requests.post(f"{BASE_URL}/api/users/{ADMIN_ID}/subscription", headers=H(ADMIN_ID),
                          json={"action": "extend", "plan": "six_months", "reason": "x"})
        assert r.status_code in (402, 403)

    def test_extend_with_reason_unblocks(self):
        r = requests.post(f"{BASE_URL}/api/users/{ADMIN_ID}/subscription", headers=H(SUPER_ID),
                          json={"action": "extend", "plan": "six_months", "reason": "TEST cash received"})
        assert r.status_code == 200, r.text
        exp = datetime.fromisoformat(r.json()["subscriptionExpiresAt"].replace("Z", "+00:00"))
        assert exp > datetime.now(timezone.utc) + timedelta(days=170)
        h = requests.get(f"{BASE_URL}/api/users/{ADMIN_ID}/subscription-history", headers=H(SUPER_ID)).json()["items"]
        assert h and h[0]["reason"] == "TEST cash received" and h[0]["action"] == "extend"
        r = requests.get(f"{BASE_URL}/api/customers", headers=H(ADMIN_ID))
        assert r.status_code == 200, r.text
        # Supervisor cache (20s) may still be stale — must clear within ~21s
        ok = False
        for _ in range(12):
            if requests.get(f"{BASE_URL}/api/customers", headers=H(SUP_ID)).status_code == 200:
                ok = True
                break
            time.sleep(2)
        assert ok, "supervisor still blocked >22s after extend"


# --- One free trial (registry) ---
class TestTrialRegistry:
    def test_trial_twice_same_user_400(self):
        uid = f"TEST_tr_{TAG}"
        phone = "90099" + str(int(time.time()))[-5:]
        CREATED_IDS.append(uid)
        CREATED_PHONES.append(phone)
        db.users.insert_one({"id": uid, "name": "TEST_Trial", "phone": phone, "phoneNorm": phone, "role": "admin",
                             "gmail": f"trial_{TAG}@gmail.com", "businessName": f"TEST Trial Biz {TAG}",
                             "disabled": False, "status": "active", "pinHash": "x"})
        r1 = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(SUPER_ID),
                           json={"action": "assign", "plan": "trial"})
        assert r1.status_code == 200, r1.text
        assert db.trial_registry.find_one({"userId": uid}) is not None
        r2 = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(SUPER_ID),
                           json={"action": "assign", "plan": "trial"})
        assert r2.status_code == 400, r2.text

        # Delete the account → registry persists; same phone re-registering with trial → 400
        db.users.delete_one({"id": uid})
        r3 = requests.post(f"{BASE_URL}/api/users", json={
            "name": "TEST_Rereg", "phone": phone, "pin": "8642", "role": "admin",
            "requestedPlan": "trial", "status": "pending"})
        assert r3.status_code == 400 and "trial" in r3.text.lower(), r3.text

        # Different phone, same gmail → 400
        phone2 = "90066" + str(int(time.time()))[-5:]
        CREATED_PHONES.append(phone2)
        r4 = requests.post(f"{BASE_URL}/api/users", json={
            "name": "TEST_Rereg2", "phone": phone2, "pin": "8643", "role": "admin",
            "gmail": f"TRIAL_{TAG}@gmail.com", "requestedPlan": "trial", "status": "pending"})
        assert r4.status_code == 400 and "trial" in r4.text.lower(), r4.text

        # Same business name (normalised) with fresh phone/gmail → 400
        phone3 = "90055" + str(int(time.time()))[-5:]
        CREATED_PHONES.append(phone3)
        r5 = requests.post(f"{BASE_URL}/api/users", json={
            "name": "TEST_Rereg3", "phone": phone3, "pin": "8644", "role": "admin",
            "gmail": f"other_{TAG}@gmail.com", "businessName": f"test trial-biz {TAG}",
            "requestedPlan": "trial", "status": "pending"})
        assert r5.status_code == 400, r5.text

    def test_assign_trial_other_user_same_gmail_400(self):
        uid = f"TEST_tr2_{TAG}"
        phone = "90044" + str(int(time.time()))[-5:]
        CREATED_IDS.append(uid)
        CREATED_PHONES.append(phone)
        db.users.insert_one({"id": uid, "name": "TEST_Trial2", "phone": phone, "phoneNorm": phone, "role": "admin",
                             "gmail": f"trial_{TAG}@gmail.com", "disabled": False, "status": "active", "pinHash": "x"})
        r = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(SUPER_ID),
                          json={"action": "assign", "plan": "trial"})
        assert r.status_code == 400, r.text
        # paid plan still fine
        r = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(SUPER_ID),
                          json={"action": "assign", "plan": "yearly"})
        assert r.status_code == 200, r.text
