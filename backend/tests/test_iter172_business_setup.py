# Iteration 172: First-time Business Setup flag (needsBusinessSetup) — creation rules + self PATCH rules
import os
import random
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
DEV = "e2e-test-device-1"
CREATED = []  # (phone, gmail)


def _rand(n=8):
    return "".join(random.choice("0123456789") for _ in range(n))


def signin(phone, pin):
    return requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": DEV})


def auth(tok, uid=None):
    h = {"Authorization": f"Bearer {tok}"}
    if uid:
        h["X-User-Id"] = uid  # /me still keys off X-User-Id (same as the app sends)
    return h


def make_registered(biz_type="vehicle_owner", activate=True):
    """Self-registration (anonymous POST /api/users) + optional Free Trial activation."""
    tag = _rand(6)
    phone = "70" + _rand(8)
    gmail = f"delivered+test_{tag}@resend.dev"
    CREATED.append((phone, gmail))
    db.otp_codes.update_one({"_id": gmail.lower()}, {"$set": {
        "code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}}, upsert=True)
    assert requests.post(f"{API}/auth/register/verify-otp", json={"gmail": gmail, "code": "123456"}).status_code == 200
    r = requests.post(f"{API}/users", json={
        "name": "TEST_Owner Setup", "phone": phone, "pin": "4321", "role": "admin", "status": "pending",
        "gmail": gmail, "businessName": f"TEST_SetupBiz{tag}", "businessType": biz_type})
    assert r.status_code in (200, 201), r.text
    uid = db.users.find_one({"phoneNorm": phone})["id"]
    if activate:
        r = requests.post(f"{API}/billing/register-select",
                          json={"phone": phone, "pin": "4321", "plan": f"{biz_type}_trial"})
        assert r.status_code == 200, r.text
    return {"phone": phone, "pin": "4321", "gmail": gmail, "id": uid}


@pytest.fixture(scope="module")
def sa_token():
    r = signin("9666888937", "1111")
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"super admin login failed {r.status_code}")
    return r.json()["sessionToken"]


@pytest.fixture(scope="module")
def ravi_token():
    r = signin("9666505054", "2288")
    if r.status_code != 200:
        pytest.skip("ravi login failed")
    return r.json()["sessionToken"]


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for phone, gmail in CREATED:
        u = db.users.find_one({"phoneNorm": phone})
        if u:
            for c in ("trial_registry", "subscription_history", "billing_orders", "signin_events"):
                db[c].delete_many({"userId": u["id"]})
            db.sessions.delete_many({"userId": u["id"]})
            db.business_settings.delete_one({"_id": u["id"]})
            db.users.delete_one({"id": u["id"]})
        db.trial_registry.delete_many({"$or": [{"phone": phone}, {"gmail": (gmail or "").lower()}]})
        if gmail:
            db.otp_codes.delete_one({"_id": gmail.lower()})
            db.otp_verified.delete_one({"_id": gmail.lower()})


# --- creation rules ---
class TestCreationFlag:
    def test_self_registration_sets_flag(self):
        u = make_registered(activate=False)
        assert db.users.find_one({"id": u["id"]}).get("needsBusinessSetup") is True

    def test_signin_and_me_expose_flag(self):
        u = make_registered()
        r = signin(u["phone"], u["pin"])
        assert r.status_code == 200, r.text
        assert r.json().get("needsBusinessSetup") is True
        me = requests.get(f"{API}/me", headers=auth(r.json()["sessionToken"], u["id"]))
        assert me.status_code == 200 and me.json().get("needsBusinessSetup") is True

    def test_super_admin_created_admin_no_flag(self, sa_token):
        phone = "70" + _rand(8)
        CREATED.append((phone, None))
        r = requests.post(f"{API}/users", headers=auth(sa_token), json={
            "name": "TEST_SA Admin", "phone": phone, "pin": "4321", "role": "admin", "status": "active",
            "businessName": "TEST_SA Biz", "businessType": "both"})
        assert r.status_code in (200, 201), r.text
        assert not db.users.find_one({"phoneNorm": phone}).get("needsBusinessSetup")

    def test_admin_created_supervisor_no_flag(self, ravi_token):
        phone = "70" + _rand(8)
        CREATED.append((phone, None))
        me = db.users.find_one({"phoneNorm": "9666505054"})
        r = requests.post(f"{API}/users", headers=auth(ravi_token), json={
            "name": "TEST_Sup", "phone": phone, "pin": "4321", "role": "supervisor", "createdBy": me["id"]})
        assert r.status_code in (200, 201), r.text
        assert not db.users.find_one({"phoneNorm": phone}).get("needsBusinessSetup")

    def test_existing_admin_no_flag(self):
        r = signin("9666505054", "2288")
        assert r.status_code == 200 and not r.json().get("needsBusinessSetup")


# --- self PATCH rules ---
class TestSelfPatch:
    def test_full_setup_lifecycle(self):
        u = make_registered("vehicle_owner")
        tok = signin(u["phone"], u["pin"]).json()["sessionToken"]
        h = auth(tok)
        # Business Type is locked (iter174): self change ignored even while flag true
        perms_ms = db.users.find_one({"id": u["id"]}).get("permissions")
        r = requests.patch(f"{API}/users/{u['id']}", headers=h, json={"businessType": "material_supplier"})
        assert r.status_code == 200, r.text
        d = db.users.find_one({"id": u["id"]})
        assert d["businessType"] == "vehicle_owner" and d.get("permissions") == perms_ms
        # business settings save (what Save & Continue does first)
        bs = requests.patch(f"{API}/business-settings", headers=h, json={
            "businessName": "TEST_Setup Done", "address": "12 Test Street, Hyderabad 500001",
            "gstin": "36ABCDE1234F1Z5", "gstRegistered": True, "phone": u["phone"], "email": u["gmail"]})
        assert bs.status_code == 200, bs.text
        g = requests.get(f"{API}/business-settings", headers=h).json()
        assert g["address"].startswith("12 Test Street") and g["businessName"] == "TEST_Setup Done"
        # same combined request as the frontend: clear flag + type + name
        r = requests.patch(f"{API}/users/{u['id']}", headers=h, json={
            "name": "TEST_Owner Final", "businessName": "TEST_Setup Done", "businessType": "both",
            "needsBusinessSetup": False})
        assert r.status_code == 200, r.text
        d = db.users.find_one({"id": u["id"]})
        assert d.get("needsBusinessSetup") is False
        assert d["businessType"] == "vehicle_owner" and d["name"] == "TEST_Owner Final"
        assert d.get("permissions") == perms_ms
        # cannot re-arm flag
        requests.patch(f"{API}/users/{u['id']}", headers=h, json={"needsBusinessSetup": True})
        assert db.users.find_one({"id": u["id"]}).get("needsBusinessSetup") is False
        # businessType self-change now ignored
        perms_before = db.users.find_one({"id": u["id"]}).get("permissions")
        r = requests.patch(f"{API}/users/{u['id']}", headers=h, json={"businessType": "vehicle_owner"})
        assert r.status_code == 200
        d = db.users.find_one({"id": u["id"]})
        assert d["businessType"] == "vehicle_owner" and d.get("permissions") == perms_before
        # re-login -> flag false
        s = signin(u["phone"], u["pin"])
        assert s.status_code == 200 and s.json().get("needsBusinessSetup") is False

    def test_permissions_reset_to_type_defaults(self):
        u = make_registered("vehicle_owner")
        h = auth(signin(u["phone"], u["pin"]).json()["sessionToken"])
        # self cannot set permissions directly
        requests.patch(f"{API}/users/{u['id']}", headers=h, json={"permissions": {"__hack": True}})
        assert "__hack" not in (db.users.find_one({"id": u["id"]}).get("permissions") or {})
        # self businessType change is ignored (type locked) -> perms stay VO defaults
        requests.patch(f"{API}/users/{u['id']}", headers=h, json={"businessType": "material_supplier"})
        d1 = db.users.find_one({"id": u["id"]})
        assert d1["businessType"] == "vehicle_owner"
        u2 = make_registered("vehicle_owner", activate=False)
        assert d1.get("permissions") == db.users.find_one({"id": u2["id"]}).get("permissions")

    def test_other_admin_cannot_clear_flag(self, ravi_token):
        u = make_registered(activate=False)
        r = requests.patch(f"{API}/users/{u['id']}", headers=auth(ravi_token), json={"needsBusinessSetup": False})
        assert r.status_code == 403
        assert db.users.find_one({"id": u["id"]}).get("needsBusinessSetup") is True

    def test_unauth_patch_401(self):
        u = make_registered(activate=False)
        r = requests.patch(f"{API}/users/{u['id']}", json={"needsBusinessSetup": False})
        assert r.status_code == 401


# --- Forgot PIN (Gmail OTP) still works ---
class TestForgotPin:
    def test_forgot_pin_lookup(self):
        u = make_registered()
        r = requests.post(f"{API}/forgot-pin/lookup", json={"phone": u["phone"]})
        assert r.status_code == 200, r.text
