# Iteration 87: GET /api/subscription-revenue (super admin) and GET /api/me
import os
import random
from datetime import datetime, timezone
import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SUPER = {"X-User-Id": "s1"}
RAVI_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
RAVI = {"X-User-Id": RAVI_ID}

_mongo = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = {"uids": []}


def _rand_phone():
    return "9" + "".join(random.choice("0123456789") for _ in range(9))


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    _mongo.subscription_history.delete_many({"userId": {"$in": STATE["uids"]}})
    _mongo.users.delete_many({"name": "TEST_Rev87 User"})


def _mk_admin():
    r = None
    for _ in range(6):
        body = {"name": "TEST_Rev87 User", "phone": _rand_phone(),
                "pin": "".join(random.choice("0123456789") for _ in range(4)),
                "role": "admin", "status": "pending",
                "gmail": f"test87_{random.randint(1, 10**8)}@gmail.com",
                "businessName": "TEST_Biz87", "requestedPlan": "six_months"}
        r = requests.post(f"{API}/users", json=body)
        if r.status_code == 400 and "already uses this password" in r.text:
            continue
        break
    assert r.status_code == 200, r.text
    STATE["uids"].append(r.json()["id"])
    return r.json()


# --- Subscription revenue ---
class TestRevenue:
    def test_no_header_403(self):
        r = requests.get(f"{API}/subscription-revenue?months=6")
        assert r.status_code in (401, 403), r.status_code

    def test_admin_403(self):
        r = requests.get(f"{API}/subscription-revenue?months=6", headers=RAVI)
        assert r.status_code == 403, r.status_code

    def test_super_shape(self):
        r = requests.get(f"{API}/subscription-revenue?months=6", headers=SUPER)
        assert r.status_code == 200, r.text
        d = r.json()
        assert len(d["months"]) == 6
        now = datetime.now(timezone.utc)
        assert d["months"][-1]["month"] == f"{now.year:04d}-{now.month:02d}"
        keys = [m["month"] for m in d["months"]]
        assert keys == sorted(keys)
        assert abs(d["total"] - sum(m["total"] for m in d["months"])) < 0.01
        for m in d["months"]:
            assert isinstance(m["total"], (int, float)) and isinstance(m["count"], int)

    def test_months_clamped(self):
        r = requests.get(f"{API}/subscription-revenue?months=100", headers=SUPER)
        assert r.status_code == 200 and len(r.json()["months"]) == 24
        r = requests.get(f"{API}/subscription-revenue?months=0", headers=SUPER)
        assert r.status_code == 200 and len(r.json()["months"]) == 1

    def test_assign_increases_current_month(self):
        before = requests.get(f"{API}/subscription-revenue?months=6", headers=SUPER).json()
        u = _mk_admin()
        a = requests.post(f"{API}/users/{u['id']}/subscription",
                          json={"action": "assign", "plan": "six_months"}, headers=SUPER)
        assert a.status_code == 200, a.text
        hist = _mongo.subscription_history.find_one({"userId": u["id"], "action": "assign"}, {"_id": 0})
        assert hist is not None
        price = float(hist.get("price") or 0)
        after = requests.get(f"{API}/subscription-revenue?months=6", headers=SUPER).json()
        diff = after["months"][-1]["total"] - before["months"][-1]["total"]
        assert abs(diff - price) < 0.01, (diff, price)
        assert after["months"][-1]["count"] == before["months"][-1]["count"] + 1
        assert abs((after["total"] - before["total"]) - price) < 0.01
        assert price == 2499.0
        STATE["price"] = price


# --- /me ---
class TestMe:
    def test_me_no_header_401(self):
        r = requests.get(f"{API}/me")
        assert r.status_code == 401, r.status_code

    def test_me_ravi(self):
        r = requests.get(f"{API}/me", headers=RAVI)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["id"] == RAVI_ID and d["role"] == "admin"
        assert "subscriptionExpiresAt" in d
        assert "_id" not in d and "securityAnswerHash" not in d

    def test_me_super(self):
        r = requests.get(f"{API}/me", headers=SUPER)
        assert r.status_code == 200 and r.json()["role"] == "super_admin"

    def test_me_unknown_user(self):
        r = requests.get(f"{API}/me", headers={"X-User-Id": "does-not-exist-xyz"})
        assert r.status_code in (401, 403), r.status_code
