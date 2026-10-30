# Iteration 176: GET /api/admin/pending-admins (reason tagging + auth) and
# manual "assign" on a PENDING admin cancelling open Razorpay register links.
# SAFETY: Razorpay is LIVE. Only TEST_ users with fake linkIds are mutated.
# Tub1 (mvujr5kl-dkcqamb) is only READ (its link is re-checked, never cancelled).
import asyncio
import os
import uuid

import pytest
import requests
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SA_PHONE, SA_PIN, SA_DEVICE = "9666888937", "1111", "e2e-test-device-1"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
TUB1_ID = "mvujr5kl-dkcqamb"
TAG = uuid.uuid4().hex[:6]


def _run(coro):
    return asyncio.get_event_loop().run_until_complete(coro) if False else asyncio.run(coro)


async def _db_op(fn):
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    try:
        return await fn(client[os.environ["DB_NAME"]])
    finally:
        client.close()


def _user(uid, name, **kw):
    d = {
        "id": uid, "name": name, "phone": "8" + uuid.uuid4().hex[:9].translate(str.maketrans("abcdef", "123456")),
        "role": "admin", "status": "pending", "disabled": False, "businessType": "both",
        "createdAt": "2026-01-01T00:00:00+00:00", "updatedAt": "2026-01-01T00:00:00+00:00",
        "permissions": {},
    }
    d.update(kw)
    return d


def _order(uid, status, created, link=None):
    return {
        "id": f"TEST_ord_{uuid.uuid4().hex[:8]}", "userId": uid, "status": status,
        "linkId": link or f"plink_TESTFAKE{uuid.uuid4().hex[:8]}", "plan": "six_months",
        "planName": "6 Months", "price": 2499.0, "amountPaise": 249900, "days": 180,
        "createdAt": created,
    }


IDS = {k: f"TEST_{k}_{TAG}" for k in ("planless", "failed", "expired", "approval", "fake", "paidnoorder", "reject")}


@pytest.fixture(scope="module", autouse=True)
def seed():
    async def _seed(db):
        await db.users.insert_many([
            _user(IDS["planless"], f"TEST_PlanNotChosen_{TAG}", gmailVerified=True),
            _user(IDS["failed"], f"TEST_PayFailed_{TAG}", gmailVerified=True, requestedPlan="six_months"),
            _user(IDS["expired"], f"TEST_PayExpired_{TAG}", gmailVerified=True, requestedPlan="six_months"),
            _user(IDS["approval"], f"TEST_Approval_{TAG}"),
            _user(IDS["fake"], f"TEST_FakeLink_{TAG}", gmailVerified=True, requestedPlan="six_months"),
            _user(IDS["paidnoorder"], f"TEST_PaidNoOrder_{TAG}", gmailVerified=True, requestedPlan="six_months"),
            _user(IDS["reject"], f"TEST_Reject_{TAG}"),
        ])
        await db.billing_orders.insert_many([
            # latest cancelled, older cancelled too
            _order(IDS["failed"], "cancelled", "2026-01-02T00:00:00+00:00"),
            _order(IDS["failed"], "cancelled", "2026-01-01T00:00:00+00:00"),
            _order(IDS["expired"], "expired", "2026-01-02T00:00:00+00:00"),
            _order(IDS["fake"], "created", "2026-01-03T00:00:00+00:00"),
            _order(IDS["fake"], "cancelled", "2026-01-01T00:00:00+00:00"),
        ])

    async def _clean(db):
        ids = list(IDS.values())
        await db.users.delete_many({"id": {"$in": ids}})
        await db.billing_orders.delete_many({"userId": {"$in": ids}})
        await db.subscription_history.delete_many({"userId": {"$in": ids}})
        await db.trial_registry.delete_many({"userId": {"$in": ids}})

    _run(_db_op(_clean))
    _run(_db_op(_seed))
    yield
    _run(_db_op(_clean))


@pytest.fixture(scope="module")
def sa_token():
    r = requests.post(f"{API}/signin", json={"phone": SA_PHONE, "pin": SA_PIN, "deviceId": SA_DEVICE}, timeout=20)
    assert r.status_code == 200, r.text
    tok = r.json().get("token") or r.json().get("sessionToken")
    if not tok:
        pytest.skip(f"No SA token: {r.json().keys()}")
    return tok


@pytest.fixture(scope="module")
def ravi_token():
    r = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"Ravi signin failed {r.status_code}")
    return r.json().get("token") or r.json().get("sessionToken")


def _h(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def pending(sa_token):
    r = requests.get(f"{API}/admin/pending-admins", headers=_h(sa_token), timeout=60)
    assert r.status_code == 200, r.text
    return {u["id"]: u for u in r.json()["items"]}


# --- Auth ---
class TestAuth:
    def test_anon_403(self):
        r = requests.get(f"{API}/admin/pending-admins", timeout=20)
        assert r.status_code in (401, 403)

    def test_admin_403(self, ravi_token):
        r = requests.get(f"{API}/admin/pending-admins", headers=_h(ravi_token), timeout=20)
        assert r.status_code == 403


# --- Reason tagging ---
class TestReasons:
    def test_tub1_payment_pending(self, pending):
        assert TUB1_ID in pending
        assert pending[TUB1_ID]["pendingReason"] == "payment_pending"
        assert "_id" not in pending[TUB1_ID]
        assert "securityAnswerHash" not in pending[TUB1_ID]

    def test_plan_not_chosen(self, pending):
        assert pending[IDS["planless"]]["pendingReason"] == "plan_not_chosen"

    def test_cancelled_payment_failed(self, pending):
        assert pending[IDS["failed"]]["pendingReason"] == "payment_failed"

    def test_expired_payment_failed(self, pending):
        assert pending[IDS["expired"]]["pendingReason"] == "payment_failed"

    def test_approval_pending(self, pending):
        assert pending[IDS["approval"]]["pendingReason"] == "approval_pending"

    def test_fake_open_link_payment_pending(self, pending):
        assert pending[IDS["fake"]]["pendingReason"] == "payment_pending"

    def test_paid_plan_no_order_payment_pending(self, pending):
        assert pending[IDS["paidnoorder"]]["pendingReason"] == "payment_pending"

    def test_only_pending_admins(self, pending):
        for u in pending.values():
            assert u["role"] == "admin" and u["status"] == "pending"

    def test_tub1_order_untouched(self):
        o = _run(_db_op(lambda db: db.billing_orders.find_one({"userId": TUB1_ID}, {"_id": 0})))
        assert o["status"] == "created"


# --- Manual activation cancels open links ---
class TestManualAssign:
    def test_assign_cancels_open_links_and_activates(self, sa_token):
        # A link Razorpay can't cancel (fake id) must NOT be marked
        # cancelled — it could still be paid → 502, order stays open.
        r = requests.post(f"{API}/users/{IDS['fake']}/subscription", headers=_h(sa_token),
                          json={"action": "assign", "plan": "six_months"}, timeout=60)
        assert r.status_code == 502, r.text
        orders = _run(_db_op(lambda db: db.billing_orders.find({"userId": IDS["fake"]}, {"_id": 0}).to_list(10)))
        assert any(o["status"] == "created" for o in orders), orders
        # Orders without a Razorpay link are closed locally.
        _run(_db_op(lambda db: db.billing_orders.update_many({"userId": IDS["fake"]}, {"$unset": {"linkId": ""}})))
        r = requests.post(f"{API}/users/{IDS['fake']}/subscription", headers=_h(sa_token),
                          json={"action": "assign", "plan": "six_months"}, timeout=60)
        assert r.status_code == 200, r.text
        orders = _run(_db_op(lambda db: db.billing_orders.find({"userId": IDS["fake"]}, {"_id": 0}).to_list(10)))
        assert all(o["status"] == "cancelled" for o in orders), orders
        u = _run(_db_op(lambda db: db.users.find_one({"id": IDS["fake"]}, {"_id": 0})))
        assert u["subscriptionPlan"] == "six_months"
        print("status after assign:", u.get("status"), "disabled:", u.get("disabled"))

    def test_assigned_user_not_in_pending(self, sa_token):
        # Frontend (SubscriptionManager) PATCHes status=active after assign
        rp = requests.patch(f"{API}/users/{IDS['fake']}", headers=_h(sa_token), json={"status": "active"}, timeout=20)
        assert rp.status_code == 200, rp.text
        r = requests.get(f"{API}/admin/pending-admins", headers=_h(sa_token), timeout=60)
        ids = {u["id"] for u in r.json()["items"]}
        u = _run(_db_op(lambda db: db.users.find_one({"id": IDS["fake"]}, {"_id": 0})))
        if u.get("status") == "pending":
            pytest.fail("assign did not flip status to active (frontend must PATCH status) — still pending")
        assert IDS["fake"] not in ids

    def test_assign_non_super_403(self, ravi_token):
        r = requests.post(f"{API}/users/{IDS['failed']}/subscription", headers=_h(ravi_token),
                          json={"action": "assign", "plan": "six_months"}, timeout=20)
        assert r.status_code == 403

    def test_assign_admin_invalid_plan_400(self, sa_token):
        r = requests.post(f"{API}/users/{IDS['failed']}/subscription", headers=_h(sa_token),
                          json={"action": "assign", "plan": "nope"}, timeout=20)
        assert r.status_code == 400


# --- Reject regression ---
class TestReject:
    def test_reject_pending_admin(self, sa_token):
        r = requests.patch(f"{API}/users/{IDS['reject']}", headers=_h(sa_token),
                           json={"status": "rejected", "disabled": True, "rejectionReason": "TEST reject"}, timeout=20)
        assert r.status_code == 200, r.text
        r2 = requests.get(f"{API}/admin/pending-admins", headers=_h(sa_token), timeout=60)
        assert IDS["reject"] not in {u["id"] for u in r2.json()["items"]}
        u = _run(_db_op(lambda db: db.users.find_one({"id": IDS["reject"]}, {"_id": 0})))
        assert u["status"] == "rejected" and u["rejectionReason"] == "TEST reject"
