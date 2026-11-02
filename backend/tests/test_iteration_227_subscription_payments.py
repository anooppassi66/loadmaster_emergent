# Iteration 227: Subscription payments ledger (paymentStatus on subscription_history,
# /subscription-payments summary/list/mark-paid/refund, /subscription-revenue received-only)
import os
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"


def _env(path, key):
    with open(path) as f:
        for line in f:
            if line.startswith(key + "="):
                return line.split("=", 1)[1].strip().strip('"')


db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
SA_PHONE, SA_PIN = "9666888937", "1111"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
TRUSTED_DEVICE = "e2e-test-device-1"
TAG = uuid.uuid4().hex[:6]
PHONES = ["9555522701", "9555522702"]
PLAN, PRICE = "six_months", 2499.0


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def sa():
    r = requests.post(f"{API}/signin", json={"phone": SA_PHONE, "pin": SA_PIN, "deviceId": TRUSTED_DEVICE}, timeout=20)
    assert r.status_code == 200, r.text
    return _auth(r.json()["sessionToken"])


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN}, timeout=20)
    assert r.status_code == 200, r.text
    tok = r.json().get("sessionToken")
    if not tok:
        pytest.skip("Ravi has no session")
    return _auth(tok)


@pytest.fixture(scope="module")
def users(sa):
    ids = []
    for i, ph in enumerate(PHONES):
        r = requests.post(f"{API}/users", headers=sa, timeout=20, json={
            "name": f"TEST_pay_{TAG}_{i}", "phone": ph, "pin": "4455", "role": "admin",
            "createdBy": "s1", "securityQuestion": "Q?", "securityAnswer": "x", "status": "active",
            "businessType": "both", "businessName": f"TEST_biz_{TAG}_{i}",
        })
        assert r.status_code in (200, 201), r.text
        ids.append(r.json()["id"])
    yield ids
    for uid in ids:
        requests.delete(f"{API}/users/{uid}", headers=sa, timeout=20)
    db.users.delete_many({"phoneNorm": {"$in": PHONES}})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.trial_registry.delete_many({"$or": [{"userId": {"$in": ids}}, {"phone": {"$in": PHONES}}]})


def _summary(sa):
    r = requests.get(f"{API}/subscription-payments/summary", headers=sa, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()


def _sub(sa, uid, **body):
    return requests.post(f"{API}/users/{uid}/subscription", headers=sa, json=body, timeout=20)


def _last_row(uid):
    return db.subscription_history.find_one({"userId": uid}, {"_id": 0}, sort=[("at", -1)])


S = {}


# Auth guards on new endpoints
class TestAuthGuards:
    def test_no_session_401(self):
        for path in ("/subscription-payments/summary", "/subscription-payments"):
            assert requests.get(f"{API}{path}", timeout=20).status_code == 401
        assert requests.post(f"{API}/subscription-payments/x/mark-paid", json={}, timeout=20).status_code == 401
        assert requests.post(f"{API}/subscription-payments/x/refund", json={"amount": 1, "reason": "r"}, timeout=20).status_code == 401

    def test_admin_403(self, ravi):
        assert requests.get(f"{API}/subscription-payments/summary", headers=ravi, timeout=20).status_code == 403
        assert requests.get(f"{API}/subscription-payments", headers=ravi, timeout=20).status_code == 403
        assert requests.post(f"{API}/subscription-payments/x/mark-paid", headers=ravi, json={}, timeout=20).status_code == 403
        assert requests.post(f"{API}/subscription-payments/x/refund", headers=ravi, json={"amount": 1, "reason": "r"}, timeout=20).status_code == 403

    def test_backfill_no_rows_without_status(self):
        assert db.subscription_history.count_documents({"paymentStatus": {"$exists": False}}) == 0


# Manual assign with payment status
class TestManualPayment:
    def test_assign_paid_with_details(self, sa, users):
        s0 = _summary(sa)
        S["s0"] = s0
        r = _sub(sa, users[0], action="assign", plan=PLAN, reason="Created by Super Admin",
                 paymentStatus="paid", paymentAmount=2000, paymentDate="2026-01-05",
                 paymentMode="UPI", paymentRef=f"TEST_REF_{TAG}")
        assert r.status_code == 200, r.text
        row = _last_row(users[0])
        assert row["paymentStatus"] == "paid" and row["amountPaid"] == 2000 and row["amountDue"] == PRICE
        assert row["paidAt"] == "2026-01-05" and row["paymentMode"] == "UPI" and row["paymentRef"] == f"TEST_REF_{TAG}"
        S["paid1"] = row["id"]
        s1 = _summary(sa)
        assert round(s1["received"] - s0["received"], 2) == 2000
        assert s1["receivedCount"] == s0["receivedCount"] + 1
        assert s1["activeSubscriptions"] == s0["activeSubscriptions"] + 1

    def test_paid_without_amount_uses_price(self, sa, users):
        r = _sub(sa, users[0], action="renew", plan=PLAN, reason="TEST renew", paymentStatus="paid")
        assert r.status_code == 200, r.text
        row = _last_row(users[0])
        assert row["paymentStatus"] == "paid" and row["amountPaid"] == PRICE and row["paymentMode"] == "Cash"
        S["paid2"] = row["id"]

    def test_renew_without_status_pending(self, sa, users):
        s0 = _summary(sa)
        r = _sub(sa, users[0], action="renew", plan=PLAN, reason="TEST renew pending")
        assert r.status_code == 200, r.text
        row = _last_row(users[0])
        assert row["paymentStatus"] == "pending" and row["amountDue"] == PRICE and row["amountPaid"] == 0
        S["pending1"] = row["id"]
        s1 = _summary(sa)
        assert round(s1["pending"] - s0["pending"], 2) == PRICE
        assert s1["pendingCount"] == s0["pendingCount"] + 1
        assert s1["received"] == s0["received"]
        assert round(s1["total"], 2) == round(s1["received"] + s1["pending"], 2)

    def test_extend_without_status_pending(self, sa, users):
        r = _sub(sa, users[0], action="extend", plan=PLAN, reason="TEST extend")
        assert r.status_code == 200, r.text
        assert _last_row(users[0])["paymentStatus"] == "pending"
        S["pending2"] = _last_row(users[0])["id"]

    def test_change_without_status_none(self, sa, users):
        s0 = _summary(sa)
        r = _sub(sa, users[0], action="change", plan="yearly")
        assert r.status_code == 200, r.text
        row = _last_row(users[0])
        assert row["paymentStatus"] == "none" and row["amountPaid"] == 0
        S["none1"] = row["id"]
        s1 = _summary(sa)
        assert s1["received"] == s0["received"] and s1["pending"] == s0["pending"]

    def test_trial_is_free(self, sa, users):
        r = _sub(sa, users[1], action="assign", plan="trial", reason="TEST trial", paymentStatus="paid")
        assert r.status_code == 200, r.text
        row = _last_row(users[1])
        assert row["paymentStatus"] == "free" and row["amountPaid"] == 0 and row["amountDue"] == 0
        S["free1"] = row["id"]

    def test_paid_zero_amount_400(self, sa, users):
        r = _sub(sa, users[1], action="assign", plan=PLAN, reason="x", paymentStatus="paid", paymentAmount=0)
        assert r.status_code == 400


# Ledger list filters
class TestLedgerList:
    def _ids(self, sa, status=None):
        r = requests.get(f"{API}/subscription-payments", headers=sa, params={"status": status} if status else None, timeout=20)
        assert r.status_code == 200, r.text
        return r.json()["items"]

    def test_filters(self, sa):
        allr = {x["id"]: x for x in self._ids(sa)}
        assert S["paid1"] in allr and S["pending1"] in allr and S["free1"] in allr
        assert S["none1"] not in allr
        assert allr[S["paid1"]]["userName"].startswith("TEST_pay_")
        assert all(x["paymentStatus"] == "paid" for x in self._ids(sa, "paid"))
        assert all(x["paymentStatus"] == "pending" for x in self._ids(sa, "pending"))
        assert S["free1"] in {x["id"] for x in self._ids(sa, "free")}
        assert "_id" not in allr[S["paid1"]]


# Mark pending as paid (no double counting)
class TestMarkPaid:
    def test_mark_paid_once(self, sa):
        s0 = _summary(sa)
        r = requests.post(f"{API}/subscription-payments/{S['pending1']}/mark-paid", headers=sa, timeout=20,
                          json={"amount": 2400, "date": "2026-01-10", "mode": "Bank Transfer", "reference": "TEST_UTR"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["paymentStatus"] == "paid" and d["amountPaid"] == 2400 and d["paidAt"] == "2026-01-10"
        assert d["paymentMode"] == "Bank Transfer" and d["paymentRef"] == "TEST_UTR"
        s1 = _summary(sa)
        assert round(s1["received"] - s0["received"], 2) == 2400
        assert round(s0["pending"] - s1["pending"], 2) == PRICE
        r2 = requests.post(f"{API}/subscription-payments/{S['pending1']}/mark-paid", headers=sa, json={"amount": 2400}, timeout=20)
        assert r2.status_code == 409
        assert _summary(sa)["received"] == s1["received"]

    def test_mark_paid_default_amount(self, sa):
        r = requests.post(f"{API}/subscription-payments/{S['pending2']}/mark-paid", headers=sa, json={}, timeout=20)
        assert r.status_code == 200 and r.json()["amountPaid"] == PRICE

    def test_mark_paid_404_and_free_409(self, sa):
        assert requests.post(f"{API}/subscription-payments/nope/mark-paid", headers=sa, json={"amount": 5}, timeout=20).status_code == 404
        assert requests.post(f"{API}/subscription-payments/{S['free1']}/mark-paid", headers=sa, json={"amount": 5}, timeout=20).status_code == 409


# Refund reduces received income
class TestRefund:
    def test_reason_required(self, sa):
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 100, "reason": "  "}, timeout=20)
        assert r.status_code == 400
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 100}, timeout=20)
        assert r.status_code in (400, 422)

    def test_over_refund_rejected(self, sa):
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 2001, "reason": "TEST"}, timeout=20)
        assert r.status_code == 400

    def test_partial_then_full(self, sa):
        s0 = _summary(sa)
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 500, "reason": "TEST partial"}, timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["paymentStatus"] == "paid" and r.json()["refundAmount"] == 500
        s1 = _summary(sa)
        assert round(s0["received"] - s1["received"], 2) == 500
        assert round(s1["refunded"] - s0["refunded"], 2) == 500
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 1501, "reason": "TEST"}, timeout=20)
        assert r.status_code == 400
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 1500, "reason": "TEST full"}, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["paymentStatus"] == "refunded" and d["refundAmount"] == 2000 and d["refundReason"] == "TEST full" and d["refundedAt"]
        s2 = _summary(sa)
        assert round(s0["received"] - s2["received"], 2) == 2000
        assert S["paid1"] in {x["id"] for x in requests.get(f"{API}/subscription-payments?status=refunded", headers=sa, timeout=20).json()["items"]}
        r = requests.post(f"{API}/subscription-payments/{S['paid1']}/refund", headers=sa, json={"amount": 1, "reason": "TEST"}, timeout=20)
        assert r.status_code == 400

    def test_refund_pending_or_free_409(self, sa):
        r = requests.post(f"{API}/subscription-payments/{S['free1']}/refund", headers=sa, json={"amount": 1, "reason": "TEST"}, timeout=20)
        assert r.status_code == 409

    def test_user_still_active_after_refund(self, sa, users):
        u = db.users.find_one({"id": users[0]})
        assert u["disabled"] is False and u["subscriptionExpiresAt"]


# Monthly revenue = received by paidAt minus refunds by refundedAt
class TestRevenue:
    def test_revenue_matches_db(self, sa):
        r = requests.get(f"{API}/subscription-revenue?months=24", headers={**sa, "X-User-Id": "s1"}, timeout=20)
        assert r.status_code == 200, r.text
        months = {m["month"]: m["total"] for m in r.json()["months"]}
        # Net of refunds, counted in the month the payment was received
        # (never negative); deleted users' rows excluded.
        live = set(db.users.distinct("id"))
        exp = {}
        for h in db.subscription_history.find({"paymentStatus": {"$in": ["paid", "refunded"]}}):
            if h.get("userId") not in live:
                continue
            k = str(h.get("paidAt") or "")[:7]
            net = float(h.get("amountPaid") or 0) - float(h.get("refundAmount") or 0)
            if k in months and net > 0:
                exp[k] = exp.get(k, 0) + net
        for k, v in exp.items():
            assert round(months[k], 2) == round(v, 2), (k, months[k], v)
        assert all(v >= 0 for v in months.values())

    def test_revenue_bearer_only(self, sa):
        # Bearer-only (no X-User-Id) — session-token model
        r = requests.get(f"{API}/subscription-revenue", headers=sa, timeout=20)
        print("revenue bearer-only status:", r.status_code, r.text[:120])
        assert r.status_code == 200, "subscription-revenue ignores Bearer session (uses X-User-Id)"
