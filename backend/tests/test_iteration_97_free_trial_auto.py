# Iteration 97: Free Trial auto-activation at self-registration (OTP verified),
# paid plan stays pending, trial_registry once-only rule, expiry 402 gate.
import os
import random
import time
import uuid
from datetime import datetime, timedelta, timezone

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
TAG = uuid.uuid4().hex[:6]
SFX = str(int(time.time()))[-4:]
PHONES = [f"95550{i}{SFX}" for i in range(1, 8)]
GMAILS = [f"test{TAG}{i}@gmail.com" for i in range(1, 8)]
BIZ = [f"TEST Biz {TAG} {i}" for i in range(1, 8)]
USED_PINS = set()


def _pin():
    while True:
        p = f"{random.randint(1000, 9999)}"
        if p not in USED_PINS:
            USED_PINS.add(p)
            return p


def _verify_otp(gmail):
    db.otp_codes.update_one(
        {"_id": gmail.lower()},
        {"$set": {"code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}},
        upsert=True,
    )
    r = requests.post(f"{BASE_URL}/api/auth/register/verify-otp", json={"gmail": gmail, "code": "123456"})
    assert r.status_code == 200, r.text
    assert r.json().get("verified") is True


def _register(i, plan, phone=None, gmail=None, biz=None):
    body = {
        "name": f"TEST_Trial {TAG} {i}", "role": "admin", "status": "pending",
        "phone": phone or PHONES[i], "gmail": gmail or GMAILS[i], "pin": _pin(),
        "businessName": biz or BIZ[i], "businessType": "vehicle_owner", "requestedPlan": plan,
    }
    for _ in range(5):
        r = requests.post(f"{BASE_URL}/api/users", json=body)
        if r.status_code == 400 and "already uses this password" in r.text:
            body["pin"] = _pin()
            continue
        return r
    return r


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    ids = [u["id"] for u in db.users.find({"$or": [{"phoneNorm": {"$in": PHONES}}, {"gmail": {"$in": GMAILS}}]})]
    ids += [r["userId"] for r in db.trial_registry.find({"gmail": {"$in": GMAILS}})]
    db.users.delete_many({"id": {"$in": ids}})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.business_settings.delete_many({"_id": {"$in": ids}})
    db.trial_registry.delete_many({"$or": [{"userId": {"$in": ids}}, {"phone": {"$in": PHONES}}, {"gmail": {"$in": GMAILS}}]})
    db.otp_verified.delete_many({"_id": {"$in": GMAILS}})
    db.otp_codes.delete_many({"_id": {"$in": GMAILS}})
    db.signin_events.delete_many({"phone": {"$in": PHONES}})


STATE = {}


class TestAutoTrial:
    # Free Trial + OTP verified -> immediately active with 30-day window
    def test_trial_auto_activates(self):
        _verify_otp(GMAILS[0])
        t0 = datetime.now(timezone.utc)
        r = _register(0, "vehicle_owner_trial")
        assert r.status_code == 200, r.text
        d = r.json()
        STATE["uid"] = d["id"]
        assert d["status"] == "active"
        u = db.users.find_one({"id": d["id"]})
        assert u["status"] == "active"
        assert u["subscriptionPlan"] == "vehicle_owner_trial"
        assert u["subscriptionPlanName"] == "Free Trial"
        start = datetime.fromisoformat(u["subscriptionStartAt"])
        exp = datetime.fromisoformat(u["subscriptionExpiresAt"])
        assert abs((start - t0).total_seconds()) < 60
        assert (exp - start) == timedelta(days=30)
        # otp_verified consumed
        assert db.otp_verified.find_one({"_id": GMAILS[0]}) is None

    def test_history_and_registry(self):
        uid = STATE["uid"]
        h = db.subscription_history.find_one({"userId": uid, "source": "auto_trial"})
        assert h and h["plan"] == "vehicle_owner_trial" and h["price"] == 0
        reg = db.trial_registry.find_one({"userId": uid})
        assert reg and reg["phone"] == PHONES[0] and reg["gmail"] == GMAILS[0]
        bs = db.business_settings.find_one({"_id": uid})
        assert bs and bs["businessName"] == BIZ[0]

    def test_me_and_signin_active(self):
        uid = STATE["uid"]
        r = requests.get(f"{BASE_URL}/api/me", headers={"X-User-Id": uid})
        assert r.status_code == 200, r.text
        r2 = requests.get(f"{BASE_URL}/api/customers", headers={"X-User-Id": uid})
        assert r2.status_code == 200, r2.text

    # Without OTP verification -> stays pending
    def test_trial_without_otp_pending(self):
        db.otp_verified.delete_many({"_id": GMAILS[1]})
        r = _register(1, "vehicle_owner_trial")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "pending"
        u = db.users.find_one({"id": d["id"]})
        assert not u.get("subscriptionPlan")
        assert db.trial_registry.find_one({"userId": d["id"]}) is None

    # Stale OTP verification (>30 min) -> stays pending
    def test_trial_stale_otp_pending(self):
        db.otp_verified.update_one({"_id": GMAILS[5]}, {"$set": {"at": datetime.now(timezone.utc) - timedelta(minutes=45)}}, upsert=True)
        r = _register(5, "vehicle_owner_trial")
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "pending"

    # Paid plan with OTP verified -> stays pending
    def test_paid_plan_pending(self):
        _verify_otp(GMAILS[2])
        r = _register(2, "vehicle_owner_six_months")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "pending"
        u = db.users.find_one({"id": d["id"]})
        assert not u.get("subscriptionPlan")
        assert u.get("requestedPlan") == "vehicle_owner_six_months"

    # Second trial: same gmail / phone / business -> 400
    @pytest.mark.parametrize("which", ["gmail", "phone", "business"])
    def test_second_trial_blocked(self, which):
        kw = {"phone": PHONES[3], "gmail": GMAILS[3], "biz": BIZ[3]}
        if which == "gmail":
            kw["gmail"] = GMAILS[0]
        elif which == "phone":
            kw["phone"] = PHONES[0] if False else PHONES[3]
            # phone already exists in users -> use registry path after deletion test; here check users dup msg
        else:
            kw["biz"] = BIZ[0].upper()
        if which == "phone":
            pytest.skip("covered in test_registry_survives_deletion (phone is unique in users)")
        _verify_otp(kw["gmail"])
        r = _register(3, "vehicle_owner_trial", **kw)
        assert r.status_code == 400, r.text
        assert "Free Trial" in r.json()["detail"]

    def test_registry_survives_deletion(self):
        uid = STATE["uid"]
        r = requests.delete(f"{BASE_URL}/api/users/{uid}", headers={"X-User-Id": "s1"})
        assert r.status_code == 200
        assert db.users.find_one({"id": uid}) is None
        assert db.trial_registry.find_one({"userId": uid}) is not None
        # same phone only (new gmail/biz)
        _verify_otp(GMAILS[4])
        r = _register(4, "vehicle_owner_trial", phone=PHONES[0], gmail=GMAILS[4], biz=BIZ[4])
        assert r.status_code == 400, r.text
        assert "Free Trial" in r.json()["detail"]
        # same gmail only
        r = _register(4, "vehicle_owner_trial", phone=PHONES[4], gmail=GMAILS[0], biz=BIZ[4])
        assert r.status_code == 400, r.text
        # same business only
        r = _register(4, "vehicle_owner_trial", phone=PHONES[4], gmail=GMAILS[4], biz=BIZ[0])
        assert r.status_code == 400, r.text
        # brand-new identity still works
        r = _register(4, "vehicle_owner_trial", phone=PHONES[4], gmail=GMAILS[4], biz=BIZ[4])
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "active"
        STATE["uid2"] = r.json()["id"]

    def test_send_otp_rejects_used_trial_gmail(self):
        r = requests.post(f"{BASE_URL}/api/auth/register/send-otp",
                          json={"gmail": GMAILS[0], "requestedPlan": "vehicle_owner_trial"})
        assert r.status_code == 400, r.text
        assert "Free Trial" in r.json()["detail"]

    # Expired trial -> business APIs 402, /api/me works
    def test_expired_blocks_business_api(self):
        uid = STATE["uid2"]
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        db.users.update_one({"id": uid}, {"$set": {"subscriptionExpiresAt": past}})
        time.sleep(21)  # _sub_cache TTL 20s
        r = requests.get(f"{BASE_URL}/api/customers", headers={"X-User-Id": uid})
        assert r.status_code == 402, r.text
        assert r.json().get("code") == "SUBSCRIPTION_EXPIRED"
        r2 = requests.get(f"{BASE_URL}/api/me", headers={"X-User-Id": uid})
        assert r2.status_code == 200, r2.text
