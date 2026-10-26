# Iteration 84: dynamic Subscription Plans (per-plan POST/PATCH), audit, registration validation, subscription snapshot
import os
import uuid
import random
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SUPER = {"X-User-Id": "s1"}
RAVI = {"X-User-Id": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"}

_mongo = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = {}


def _rand_phone():
    return "9" + "".join(random.choice("0123456789") for _ in range(9))


def _rand_pin():
    return "".join(random.choice("0123456789") for _ in range(4))


def _mk_admin(plan, gmail):
    for _ in range(5):
        body = {"name": "TEST_Plan User", "phone": _rand_phone(), "pin": _rand_pin(), "role": "admin",
                "status": "pending", "gmail": gmail, "businessName": "TEST_Biz", "requestedPlan": plan}
        r = requests.post(f"{API}/users", json=body)
        if r.status_code == 400 and "already uses this password" in r.text:
            continue
        return r
    return r


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    _mongo.subscription_plans.delete_many({"key": {"$regex": "^test_"}})
    _mongo.users.delete_many({"name": "TEST_Plan User"})
    _mongo.subscription_history.delete_many({"userId": {"$in": STATE.get("uids", [])}})
    _mongo.subscription_plan_audit.delete_many({"planKey": {"$regex": "^test_"}})


# --- Public catalogue / auth gating ---
class TestCatalogueAccess:
    def test_public_enabled_sorted(self):
        r = requests.get(f"{API}/subscription-plans")
        assert r.status_code == 200
        plans = r.json()["plans"]
        assert all(p["enabled"] for p in plans)
        orders = [p["sortOrder"] for p in plans]
        assert orders == sorted(orders)
        keys = [p["key"] for p in plans]
        assert {"trial", "six_months", "yearly"} <= set(keys)
        assert all("_id" not in p for p in plans)
        trial = next(p for p in plans if p["key"] == "trial")
        assert trial["days"] == 30 and trial["price"] == 0

    def test_all_requires_super(self):
        assert requests.get(f"{API}/subscription-plans?all=true").status_code == 403
        assert requests.get(f"{API}/subscription-plans?all=true", headers=RAVI).status_code == 403
        r = requests.get(f"{API}/subscription-plans?all=true", headers=SUPER)
        assert r.status_code == 200 and len(r.json()["plans"]) >= 3

    def test_audit_requires_super(self):
        assert requests.get(f"{API}/subscription-plans/audit").status_code == 403
        assert requests.get(f"{API}/subscription-plans/audit", headers=RAVI).status_code == 403
        r = requests.get(f"{API}/subscription-plans/audit", headers=SUPER)
        assert r.status_code == 200 and isinstance(r.json()["items"], list)


# --- Create / edit plans ---
class TestPlanCrud:
    def test_create_forbidden_non_super(self):
        body = {"name": "TEST Hack", "price": 1, "durationValue": 1, "durationUnit": "months"}
        assert requests.post(f"{API}/subscription-plans", json=body).status_code == 403
        assert requests.post(f"{API}/subscription-plans", json=body, headers=RAVI).status_code == 403
        assert requests.patch(f"{API}/subscription-plans/trial", json={"price": 5}, headers=RAVI).status_code == 403

    def test_create_validation(self):
        bad = [{"name": "TEST x", "price": -1}, {"name": "TEST x", "durationUnit": "weeks"},
               {"name": "TEST x", "durationValue": 0}, {"name": "   "}]
        for b in bad:
            r = requests.post(f"{API}/subscription-plans", json=b, headers=SUPER)
            assert r.status_code == 400, (b, r.text)

    def test_create_3_months(self):
        body = {"name": "TEST 3 Months", "displayName": "TEST Quarterly", "price": 1299, "durationValue": 3,
                "durationUnit": "months", "description": "d", "features": ["A", " ", "B"], "badge": "New",
                "recommended": False, "enabled": True}
        r = requests.post(f"{API}/subscription-plans", json=body, headers=SUPER)
        assert r.status_code == 200, r.text
        p = r.json()
        assert p["key"] == "test_3_months"
        assert p["days"] == 90
        assert p["displayName"] == "TEST Quarterly"
        assert p["features"] == ["A", "B"]
        assert "_id" not in p
        STATE["key"] = p["key"]
        pub = requests.get(f"{API}/subscription-plans").json()["plans"]
        assert any(x["key"] == "test_3_months" for x in pub)
        aud = requests.get(f"{API}/subscription-plans/audit", headers=SUPER).json()["items"]
        assert any(a["planKey"] == "test_3_months" and a["action"] == "create" for a in aud)

    def test_duplicate_name_new_slug(self):
        r = requests.post(f"{API}/subscription-plans", json={"name": "TEST 3 Months", "enabled": False}, headers=SUPER)
        assert r.status_code == 200
        assert r.json()["key"] == "test_3_months_2"

    def test_price_change_audit(self):
        r = requests.patch(f"{API}/subscription-plans/test_3_months", json={"price": 1499}, headers=SUPER)
        assert r.status_code == 200 and r.json()["price"] == 1499
        aud = requests.get(f"{API}/subscription-plans/audit", headers=SUPER).json()["items"]
        top = next(a for a in aud if a["planKey"] == "test_3_months")
        assert top["action"] == "price_change"
        assert top["changes"]["price"] == [1299, 1499]

    def test_disable_enable(self):
        r = requests.patch(f"{API}/subscription-plans/test_3_months", json={"enabled": False}, headers=SUPER)
        assert r.status_code == 200 and r.json()["enabled"] is False
        pub = requests.get(f"{API}/subscription-plans").json()["plans"]
        assert not any(x["key"] == "test_3_months" for x in pub)
        alls = requests.get(f"{API}/subscription-plans?all=true", headers=SUPER).json()["plans"]
        assert any(x["key"] == "test_3_months" for x in alls)
        aud = requests.get(f"{API}/subscription-plans/audit", headers=SUPER).json()["items"]
        assert next(a for a in aud if a["planKey"] == "test_3_months")["action"] == "disable"

    def test_hidden_plan_rejected_on_register(self):
        r = _mk_admin("test_3_months", f"test_{uuid.uuid4().hex[:6]}@gmail.com")
        assert r.status_code == 400 and "Invalid plan" in r.text
        r = _mk_admin("nonexistent_plan", f"test_{uuid.uuid4().hex[:6]}@gmail.com")
        assert r.status_code == 400
        r = requests.post(f"{API}/auth/register/send-otp", json={"gmail": "test_x@gmail.com", "requestedPlan": "test_3_months"})
        assert r.status_code == 400

    def test_enable_again(self):
        r = requests.patch(f"{API}/subscription-plans/test_3_months", json={"enabled": True}, headers=SUPER)
        assert r.status_code == 200
        aud = requests.get(f"{API}/subscription-plans/audit", headers=SUPER).json()["items"]
        assert next(a for a in aud if a["planKey"] == "test_3_months")["action"] == "enable"

    def test_recommended_single(self):
        r = requests.patch(f"{API}/subscription-plans/test_3_months", json={"recommended": True}, headers=SUPER)
        assert r.status_code == 200
        alls = requests.get(f"{API}/subscription-plans?all=true", headers=SUPER).json()["plans"]
        recs = [p["key"] for p in alls if p.get("recommended")]
        assert recs == ["test_3_months"], recs
        # restore trial
        requests.patch(f"{API}/subscription-plans/trial", json={"recommended": True}, headers=SUPER)
        alls = requests.get(f"{API}/subscription-plans?all=true", headers=SUPER).json()["plans"]
        assert [p["key"] for p in alls if p.get("recommended")] == ["trial"]

    def test_patch_404(self):
        assert requests.patch(f"{API}/subscription-plans/nope_xyz", json={"price": 1}, headers=SUPER).status_code == 404


# --- Registration validation & Free Trial once per Gmail ---
class TestRegistration:
    def test_valid_plan_snapshot(self):
        r = _mk_admin("test_3_months", f"test_{uuid.uuid4().hex[:6]}@gmail.com")
        assert r.status_code == 200, r.text
        u = r.json()
        STATE.setdefault("uids", []).append(u["id"])
        STATE["paid_uid"] = u["id"]
        assert u.get("requestedPlanName") == "TEST Quarterly"
        assert u.get("requestedPlanPrice") == 1499
        assert u.get("requestedPlanDays") == 90

    def test_free_trial_once(self):
        gmail = f"test_ft_{uuid.uuid4().hex[:6]}@gmail.com"
        r1 = _mk_admin("trial", gmail)
        assert r1.status_code == 200, r1.text
        STATE.setdefault("uids", []).append(r1.json()["id"])
        assert r1.json().get("requestedPlanName") == "Free Trial"
        r2 = _mk_admin("trial", gmail.upper())
        assert r2.status_code == 400 and "Free Trial" in r2.text
        r3 = requests.post(f"{API}/auth/register/send-otp", json={"gmail": gmail, "requestedPlan": "trial"})
        assert r3.status_code == 400 and "Free Trial" in r3.text


# --- Super Admin assigning subscriptions (snapshot) ---
class TestAssign:
    def test_assign_forbidden(self):
        uid = STATE["paid_uid"]
        body = {"action": "assign", "plan": "test_3_months"}
        assert requests.post(f"{API}/users/{uid}/subscription", json=body).status_code == 403
        assert requests.post(f"{API}/users/{uid}/subscription", json=body, headers=RAVI).status_code == 403

    def test_assign_snapshot_and_price_edit(self):
        uid = STATE["paid_uid"]
        r = requests.post(f"{API}/users/{uid}/subscription", json={"action": "assign", "plan": "test_3_months"}, headers=SUPER)
        assert r.status_code == 200, r.text
        u = r.json()
        assert u["subscriptionPlan"] == "test_3_months"
        assert u["subscriptionPlanName"] == "TEST Quarterly"
        assert u["subscriptionPrice"] == 1499
        assert u["subscriptionDays"] == 90
        h = requests.get(f"{API}/users/{uid}/subscription-history", headers=SUPER)
        assert h.status_code == 200
        items = h.json()["items"]
        assert items and items[0]["plan"] == "test_3_months" and items[0]["price"] == 1499 and items[0]["source"] == "manual"
        # edit price → user snapshot unchanged
        assert requests.patch(f"{API}/subscription-plans/test_3_months", json={"price": 1999}, headers=SUPER).status_code == 200
        users = requests.get(f"{API}/users", headers=SUPER).json()
        users = users if isinstance(users, list) else users.get("users", users.get("items", []))
        me = next(x for x in users if x["id"] == uid)
        assert me["subscriptionPrice"] == 1499
        assert me["subscriptionPlanName"] == "TEST Quarterly"

    def test_history_forbidden_other(self):
        uid = STATE["paid_uid"]
        assert requests.get(f"{API}/users/{uid}/subscription-history", headers=RAVI).status_code == 403
