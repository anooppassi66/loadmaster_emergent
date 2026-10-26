# Iteration 91: Super Admin "+ Add User" → Admin with business fields + plan
# assigned at creation (POST /api/users then POST /api/users/{id}/subscription).
import os
import uuid
from datetime import datetime, timezone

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
PHONES = ["9555500091", "9555500092", "9555500093", "9555500094", "9555500095"]
GMAIL_PAID = f"test_paid_{TAG}@example.com"
GMAIL_TRIAL = f"test_trial_{TAG}@example.com"


def H(uid=SUPER_ID):
    return {"X-User-Id": uid, "Content-Type": "application/json"}


def _create(phone, pin, role="admin", **extra):
    body = {"name": f"TEST_{role}_{TAG}", "phone": phone, "pin": pin, "role": role,
            "createdBy": SUPER_ID, "securityQuestion": "Q?", "securityAnswer": "x", "status": "active"}
    body.update(extra)
    return requests.post(f"{BASE_URL}/api/users", json=body, headers=H(), timeout=20)


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    ids = [u["id"] for u in db.users.find({"phoneNorm": {"$in": PHONES}})]
    db.users.delete_many({"phoneNorm": {"$in": PHONES}})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.trial_registry.delete_many({"$or": [{"userId": {"$in": ids}}, {"phone": {"$in": PHONES}},
                                           {"gmail": {"$regex": TAG}}]})


class TestCreateAdminWithPlan:
    state = {}

    # Create admin with business fields + paid plan
    def test_create_admin_with_business_fields(self):
        r = _create(PHONES[0], "7391", businessName=f"TEST Biz {TAG}", businessType="both",
                    gmail=GMAIL_PAID, requestedPlan="six_months")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["businessName"] == f"TEST Biz {TAG}"
        assert d.get("businessType") == "both"
        assert d["gmail"] == GMAIL_PAID
        assert d.get("requestedPlan") == "six_months"
        assert "_id" not in d
        TestCreateAdminWithPlan.state["id"] = d["id"]

    # Assign plan with reason 'Created by Super Admin'
    def test_assign_plan_created_by_sa(self):
        uid = self.state.get("id") or pytest.skip("no user")
        r = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(),
                          json={"action": "assign", "plan": "six_months", "reason": "Created by Super Admin"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["subscriptionPlan"] == "six_months"
        exp = datetime.fromisoformat(d["subscriptionExpiresAt"].replace("Z", "+00:00"))
        days = (exp - datetime.now(timezone.utc)).days
        assert 178 <= days <= 181, days

    # Verify DB persistence
    def test_db_state(self):
        uid = self.state.get("id") or pytest.skip("no user")
        u = db.users.find_one({"id": uid})
        assert u["businessType"] == "both" and u["gmail"] == GMAIL_PAID
        assert u["subscriptionPlanName"]
        assert u.get("status") == "active" and u.get("disabled") is False
        h = db.subscription_history.find_one({"userId": uid})
        assert h and h["reason"] == "Created by Super Admin" and h["action"] == "assign"
        assert db.trial_registry.find_one({"userId": uid}) is None  # paid plan, no trial row

    # Non super admin cannot assign
    def test_assign_requires_super_admin(self):
        uid = self.state.get("id") or pytest.skip("no user")
        r = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(uid),
                          json={"action": "assign", "plan": "six_months", "reason": "x"})
        assert r.status_code in (401, 402, 403), r.text


class TestFreeTrialOnce:
    # First admin on trial: create + assign trial OK, registers trial
    def test_trial_first_ok(self):
        r = _create(PHONES[1], "7392", businessName=f"TEST Trial Biz {TAG}", businessType="vehicle_owner",
                    gmail=GMAIL_TRIAL, requestedPlan="trial")
        assert r.status_code == 200, r.text
        uid = r.json()["id"]
        r2 = requests.post(f"{BASE_URL}/api/users/{uid}/subscription", headers=H(),
                           json={"action": "assign", "plan": "trial", "reason": "Created by Super Admin"})
        assert r2.status_code == 200, r2.text
        assert db.trial_registry.find_one({"userId": uid}) is not None

    # Second admin same gmail + trial rejected at create
    def test_trial_same_gmail_rejected(self):
        r = _create(PHONES[2], "7393", businessName=f"TEST Other {TAG}", businessType="both",
                    gmail=GMAIL_TRIAL, requestedPlan="trial")
        assert r.status_code == 400, r.text
        assert "Free Trial" in r.json().get("detail", "")
        assert db.users.find_one({"phoneNorm": PHONES[2]}) is None

    # Same gmail with paid plan is allowed
    def test_same_gmail_paid_ok(self):
        r = _create(PHONES[3], "7394", businessName=f"TEST Paid2 {TAG}", businessType="both",
                    gmail=GMAIL_TRIAL, requestedPlan="six_months")
        assert r.status_code == 200, r.text


class TestSupervisorCreate:
    # Supervisor create without business fields still works
    def test_supervisor_create(self):
        r = _create(PHONES[4], "7395", role="supervisor")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["role"] == "supervisor" and not d.get("businessName") and not d.get("requestedPlan")
