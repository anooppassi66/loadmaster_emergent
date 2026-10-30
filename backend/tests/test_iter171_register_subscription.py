# Iteration 171: Registration Step 1 (no plan) -> Subscription step (register-select) -> signin 402 routing
import os
import random
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
_mc = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
db = _mc[os.environ.get("DB_NAME", "test_database")]

CREATED = []  # (phone, gmail)


def _rand(n=8):
    return "".join(random.choice("0123456789") for _ in range(n))


def make_pending(biz_type="vehicle_owner", verified=True, biz_name=None):
    """Create a pending admin exactly like Step 1 of the UI does."""
    tag = _rand(6)
    phone = "70" + _rand(8)
    gmail = f"delivered+test_{tag}@resend.dev"
    biz = biz_name or f"TEST_Biz{tag}"
    CREATED.append((phone, gmail))
    if verified:
        # Seed the OTP directly (avoids the email provider rate limit), then verify via API.
        db.otp_codes.update_one({"_id": gmail.lower()}, {"$set": {
            "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)
        r = requests.post(f"{API}/auth/register/verify-otp", json={"gmail": gmail, "code": "123456"})
        assert r.status_code == 200, r.text
    r = requests.post(f"{API}/users", json={
        "name": "TEST_Owner Kumar", "phone": phone, "pin": "4321", "role": "admin",
        "status": "pending", "gmail": gmail, "businessName": biz, "businessType": biz_type})
    assert r.status_code in (200, 201), r.text
    u = db.users.find_one({"phoneNorm": phone})
    assert u["status"] == "pending"
    return {"phone": phone, "pin": "4321", "gmail": gmail, "biz": biz, "id": u["id"]}


def sel(u, **kw):
    return requests.post(f"{API}/billing/register-select", json={"phone": u["phone"], "pin": u["pin"], **kw})


def signin(phone, pin):
    return requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for phone, gmail in CREATED:
        u = db.users.find_one({"phoneNorm": phone})
        if u:
            db.trial_registry.delete_many({"userId": u["id"]})
            db.subscription_history.delete_many({"userId": u["id"]})
            keys = (os.environ.get("RAZORPAY_KEY_ID"), os.environ.get("RAZORPAY_KEY_SECRET"))
            for o in db.billing_orders.find({"userId": u["id"], "status": "created"}):
                try:  # never leave a LIVE payment link open
                    requests.post(f"https://api.razorpay.com/v1/payment_links/{o['linkId']}/cancel", auth=keys, timeout=15)
                except Exception:
                    pass
            db.billing_orders.delete_many({"userId": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": phone}, {"gmail": gmail.lower()}]})
        db.otp_codes.delete_one({"_id": gmail.lower()})
        db.otp_verified.delete_one({"_id": gmail.lower()})


# --- Step 1 account creation ---
class TestStep1:
    def test_created_pending_no_plan_gmail_verified(self):
        u = make_pending()
        d = db.users.find_one({"id": u["id"]})
        assert d.get("requestedPlan") in (None, "")
        assert d.get("gmailVerified") is True
        assert db.otp_verified.find_one({"_id": u["gmail"].lower()}) is None  # single-use marker

    def test_unverified_has_no_flag(self):
        u = make_pending(verified=False)
        assert not db.users.find_one({"id": u["id"]}).get("gmailVerified")


# --- register-select auth + profile ---
class TestRegisterSelectAuth:
    def test_returns_profile(self):
        u = make_pending("material_supplier")
        r = sel(u)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "pending" and j["businessName"] == u["biz"]
        assert j["businessType"] == "material_supplier" and j["name"] == "TEST_Owner Kumar"

    def test_wrong_pin_401_and_lock(self):
        phone = "71" + _rand(8)
        codes = [requests.post(f"{API}/billing/register-select", json={"phone": phone, "pin": "0000"}).status_code for _ in range(6)]
        assert codes[:5] == [401] * 5 and codes[5] == 429, codes

    def test_non_pending_400(self):
        r = requests.post(f"{API}/billing/register-select", json={"phone": "9666505054", "pin": "2288"})
        assert r.status_code == 400 and "already active" in r.json()["detail"]


# --- edit business details / plan validation ---
class TestEditAndPlans:
    def test_edit_name_type_resets_plan_and_perms(self):
        u = make_pending("vehicle_owner")
        r = sel(u, plan="vehicle_owner_six_months")
        assert r.status_code == 200 and r.json()["requestedPlan"] == "vehicle_owner_six_months"
        perms_before = db.users.find_one({"id": u["id"]}).get("permissions")
        r = sel(u, businessName=u["biz"] + "X", businessType="material_supplier")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["businessName"] == u["biz"] + "X" and j["businessType"] == "material_supplier"
        assert j["requestedPlan"] is None
        d = db.users.find_one({"id": u["id"]})
        assert d.get("requestedPlanPrice") is None
        assert d.get("permissions") != perms_before, "permissions defaults not reset"

    def test_invalid_type_400(self):
        u = make_pending("vehicle_owner", verified=False)
        assert sel(u, businessType="bogus").status_code == 400

    def test_other_type_plan_400(self):
        u = make_pending("vehicle_owner", verified=False)
        r = sel(u, plan="material_supplier_six_months")
        assert r.status_code == 400 and "Business Type" in r.json()["detail"]

    def test_free_trial_needs_verified_gmail(self):
        u = make_pending("vehicle_owner", verified=False)
        r = sel(u, plan="vehicle_owner_trial")
        assert r.status_code == 400
        assert db.users.find_one({"id": u["id"]})["status"] == "pending"


# --- Free trial activation, once only, no double activation ---
class TestFreeTrial:
    def test_trial_activates_and_once(self):
        u = make_pending("vehicle_owner")
        r = sel(u, plan="vehicle_owner_trial")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["status"] == "active" and j["subscriptionStartAt"] and j["subscriptionExpiresAt"]
        assert sel(u, plan="vehicle_owner_trial").status_code == 400
        assert db.trial_registry.count_documents({"userId": u["id"]}) == 1
        s = signin(u["phone"], u["pin"])
        assert s.status_code == 200, s.text
        # same business name -> trial blocked
        u2 = make_pending("vehicle_owner", biz_name=u["biz"])
        r2 = sel(u2, plan="vehicle_owner_trial")
        assert r2.status_code == 400 and "Free Trial" in r2.json()["detail"]
        assert db.users.find_one({"id": u2["id"]})["status"] == "pending"

    def test_concurrent_trial_single_activation(self):
        u = make_pending("material_supplier")
        res = []
        ts = [threading.Thread(target=lambda: res.append(sel(u, plan="material_supplier_trial").status_code)) for _ in range(4)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        assert res.count(200) >= 1
        time.sleep(0.5)
        assert db.users.find_one({"id": u["id"]})["status"] == "active"
        assert db.trial_registry.count_documents({"userId": u["id"]}) == 1, res
        assert db.subscription_history.count_documents({"userId": u["id"]}) == 1, res


# --- signin 402 routing + paid plan payment link + register-status ---
class TestSigninAndPayLink:
    def test_signin_pending_states(self):
        u = make_pending("vehicle_owner")
        r = signin(u["phone"], u["pin"])
        assert r.status_code == 402 and "PAYMENT_PENDING" in r.json()["detail"], r.text
        assert sel(u, plan="vehicle_owner_yearly").status_code == 200
        r = signin(u["phone"], u["pin"])
        assert r.status_code == 402 and "Complete the payment" in r.json()["detail"], r.text
        # unverified + no plan -> approval message (403)
        v = make_pending("vehicle_owner", verified=False)
        assert signin(v["phone"], v["pin"]).status_code == 403

    def test_register_link_and_status(self):
        u = make_pending("material_supplier")
        assert sel(u, plan="material_supplier_six_months").status_code == 200
        r1 = requests.post(f"{API}/billing/register-link", json={"phone": u["phone"], "pin": u["pin"]})
        if r1.status_code == 503:
            pytest.skip("Razorpay not configured")
        assert r1.status_code == 200, r1.text
        j1 = r1.json()
        assert j1["url"] and j1["amount"] == 2499
        r2 = requests.post(f"{API}/billing/register-link", json={"phone": u["phone"], "pin": u["pin"]})
        assert r2.status_code == 200
        o1 = db.billing_orders.find_one({"id": j1["orderId"]})
        assert o1["status"] == "cancelled"
        st = requests.get(f"{API}/billing/register-status/{r2.json()['orderId']}").json()
        assert st["status"] == "created" and "transactionId" not in st and "expiresAt" not in st
        assert requests.get(f"{API}/billing/register-status/nope-123").status_code == 404

    def test_active_login_unaffected(self):
        r = signin("9666505054", "2288")
        assert r.status_code == 200 and r.json().get("role") == "admin"
