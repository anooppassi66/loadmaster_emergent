# Iteration 173: register-select trialUsed flag (Hide Used Trial) + POST /api/gst/lookup (GSTIN auto-fill)
import os
import random
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

CREATED = []  # (phone, gmail)
REG_IDS = []  # trial_registry ids we inserted
RELIANCE = "27AAACR5055K1Z7"


def _rand(n=8):
    return "".join(random.choice("0123456789") for _ in range(n))


def make_pending(biz_type="vehicle_owner", gmail=None, biz_name=None, phone=None):
    tag = _rand(6)
    phone = phone or ("70" + _rand(8))
    gmail = gmail or f"delivered+test_{tag}@resend.dev"
    biz = biz_name or f"TEST_Biz{tag}"
    CREATED.append((phone, gmail))
    db.otp_codes.update_one({"_id": gmail.lower()}, {"$set": {
        "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)
    r = requests.post(f"{API}/auth/register/verify-otp", json={"gmail": gmail, "code": "123456"})
    assert r.status_code == 200, r.text
    r = requests.post(f"{API}/users", json={
        "name": "TEST_Owner Kumar", "phone": phone, "pin": "4321", "role": "admin",
        "status": "pending", "gmail": gmail, "businessName": biz, "businessType": biz_type})
    assert r.status_code in (200, 201), r.text
    u = db.users.find_one({"phoneNorm": phone})
    return {"phone": phone, "pin": "4321", "gmail": gmail, "biz": biz, "id": u["id"]}


def sel(u, **kw):
    return requests.post(f"{API}/billing/register-select", json={"phone": u["phone"], "pin": u["pin"], **kw})


def add_registry(**kw):
    rid = "TEST_" + str(uuid.uuid4())
    REG_IDS.append(rid)
    db.trial_registry.insert_one({"id": rid, "userId": "TEST_x", "phone": None, "gmail": None,
                                  "business": None, "at": datetime.now(timezone.utc).isoformat(), **kw})


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    db.trial_registry.delete_many({"id": {"$in": REG_IDS}})
    for phone, gmail in CREATED:
        for u in db.users.find({"phoneNorm": phone}):
            for c in ("trial_registry", "subscription_history", "billing_orders", "signin_events", "sessions"):
                db[c].delete_many({"userId": u["id"]})
            db.business_settings.delete_one({"_id": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": phone}, {"gmail": gmail.lower()}]})
        db.otp_codes.delete_one({"_id": gmail.lower()})
        db.otp_verified.delete_one({"_id": gmail.lower()})


# --- Hide Used Trial: trialUsed flag ---
class TestTrialUsed:
    def test_fresh_user_trial_unused(self):
        u = make_pending()
        r = sel(u)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["trialUsed"] is False and j["status"] == "pending"

    def test_gmail_in_registry(self):
        u = make_pending()
        add_registry(gmail=u["gmail"].lower())
        assert sel(u).json()["trialUsed"] is True

    def test_phone_in_registry(self):
        u = make_pending()
        add_registry(phone=u["phone"])
        assert sel(u).json()["trialUsed"] is True

    def test_business_in_registry(self):
        u = make_pending()
        a = make_pending("vehicle_owner")
        assert sel(a, plan="vehicle_owner_trial").json()["status"] == "active"
        # same business name as a user who already took the trial
        b = make_pending("vehicle_owner", biz_name=a["biz"])
        assert sel(b).json()["trialUsed"] is True
        assert sel(u).json()["trialUsed"] is False

    def test_other_user_same_gmail_used_trial(self):
        # Another (non-registry) user with the same gmail who has a ₹0 plan
        u = make_pending()
        db.users.insert_one({"id": "TEST_" + _rand(10), "name": "TEST_ghost", "role": "admin", "status": "active",
                             "phoneNorm": "TEST_ghost_" + u["phone"], "gmail": u["gmail"], "subscriptionPlan": "trial",
                             "subscriptionPrice": 0.0})
        CREATED.append(("TEST_ghost_" + u["phone"], u["gmail"]))
        assert sel(u).json()["trialUsed"] is True

    def test_trial_used_cannot_pick_trial(self):
        u = make_pending()
        add_registry(phone=u["phone"])
        r = sel(u, plan="vehicle_owner_trial")
        assert r.status_code == 400 and "Free Trial" in r.json()["detail"]
        assert db.users.find_one({"id": u["id"]})["status"] == "pending"

    def test_after_trial_activation_status_active(self):
        u = make_pending("material_supplier")
        j = sel(u, plan="material_supplier_trial").json()
        assert j["status"] == "active" and j["trialUsed"] is False  # flag only computed while pending


# --- GSTIN lookup ---
@pytest.fixture(scope="module")
def token():
    u = make_pending("vehicle_owner")
    assert sel(u, plan="vehicle_owner_trial").json()["status"] == "active"
    r = requests.post(f"{API}/signin", json={"phone": u["phone"], "pin": u["pin"], "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    j = r.json()
    t = j.get("token") or j.get("sessionToken") or (j.get("session") or {}).get("token")
    if not t:
        pytest.skip(f"no token in signin response keys={list(j.keys())}")
    return t


class TestGstLookup:
    def test_no_auth_401(self):
        r = requests.post(f"{API}/gst/lookup", json={"gstin": RELIANCE})
        assert r.status_code == 401

    def test_bad_checksum_400(self, token):
        r = requests.post(f"{API}/gst/lookup", json={"gstin": "27AAACR5055K1ZK"},
                          headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 400 and "Invalid GSTIN" in r.json()["detail"]

    def test_bad_format_400(self, token):
        r = requests.post(f"{API}/gst/lookup", json={"gstin": "ABC"}, headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 400

    def test_valid_reliance_lookup(self, token):
        r = requests.post(f"{API}/gst/lookup", json={"gstin": RELIANCE}, headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        j = r.json()
        assert j["gstin"] == RELIANCE
        assert "RELIANCE" in (j["legalName"] + j["tradeName"]).upper()
        assert j["address"]
