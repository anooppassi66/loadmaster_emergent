# Iteration 83 — Subscription plan catalogue (GET/POST /api/subscription-plans)
# and Free-Trial-once-per-Gmail enforcement in POST /api/users.
import os
import random
import uuid

import pytest
import requests


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not url:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    url = line.split("=", 1)[1].strip().strip('"')
    return url.rstrip("/")


BASE_URL = _base()
SUPER_ADMIN_ID = "s1"

DEFAULT_PLANS = [
    {"key": "trial", "name": "Free Trial", "price": 0, "tagline": "Try all features for free",
     "features": ["All features included", "No payment required"], "badge": "Recommended", "enabled": True},
    {"key": "six_months", "name": "6 Months", "price": 2499, "tagline": "Best for growing businesses",
     "features": ["All features included", "Priority support"], "badge": "", "enabled": True},
    {"key": "yearly", "name": "1 Year", "price": 4499, "tagline": "Best value for long term",
     "features": ["All features included", "Priority support"], "badge": "Most Popular", "enabled": True},
]


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module", autouse=True)
def restore_defaults(client):
    yield
    r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": DEFAULT_PLANS},
                    headers={"X-User-Id": SUPER_ADMIN_ID})
    assert r.status_code == 200


# ---- Plan catalogue ----
class TestPlanCatalogue:
    def test_get_plans_returns_three_with_days(self, client):
        r = client.get(f"{BASE_URL}/api/subscription-plans")
        assert r.status_code == 200
        plans = r.json()["plans"]
        days = {p["key"]: p["days"] for p in plans}
        assert days == {"trial": 30, "six_months": 182, "yearly": 365}
        prices = {p["key"]: p["price"] for p in plans}
        assert prices["trial"] == 0

    def test_post_without_actor_forbidden(self, client):
        r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": DEFAULT_PLANS})
        assert r.status_code == 403

    def test_post_with_non_super_admin_forbidden(self, client):
        users = client.get(f"{BASE_URL}/api/users").json()
        admin = next((u for u in users if u.get("role") == "admin" and not u.get("disabled")), None)
        if not admin:
            pytest.skip("no admin user")
        r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": DEFAULT_PLANS},
                        headers={"X-User-Id": admin["id"]})
        assert r.status_code == 403

    def test_post_unknown_plan_key_400(self, client):
        bad = [{**DEFAULT_PLANS[0], "key": "lifetime"}]
        r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": bad},
                        headers={"X-User-Id": SUPER_ADMIN_ID})
        assert r.status_code == 400

    def test_post_negative_price_400(self, client):
        bad = [{**DEFAULT_PLANS[1], "price": -5}]
        r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": bad},
                        headers={"X-User-Id": SUPER_ADMIN_ID})
        assert r.status_code == 400

    def test_super_admin_save_and_persist(self, client):
        edited = [dict(p) for p in DEFAULT_PLANS]
        edited[2] = {**edited[2], "price": 3999, "features": ["  A  ", "", "B"]}
        r = client.post(f"{BASE_URL}/api/subscription-plans", json={"plans": edited},
                        headers={"X-User-Id": SUPER_ADMIN_ID})
        assert r.status_code == 200
        saved = {p["key"]: p for p in r.json()["plans"]}
        assert saved["yearly"]["price"] == 3999
        assert saved["yearly"]["features"] == ["A", "B"]
        assert saved["yearly"]["days"] == 365
        g = client.get(f"{BASE_URL}/api/subscription-plans").json()["plans"]
        assert {p["key"]: p["price"] for p in g}["yearly"] == 3999


# ---- Free trial once per Gmail ----
class TestTrialOncePerGmail:
    created = []

    @classmethod
    def teardown_class(cls):
        for uid in cls.created:
            requests.delete(f"{BASE_URL}/api/users/{uid}")

    def _payload(self, gmail, plan):
        return {
            "name": "TEST_PlanUser",
            "phone": "7" + "".join(random.choice("0123456789") for _ in range(9)),
            "pin": "".join(random.choice("0123456789") for _ in range(4)),
            "role": "admin",
            "status": "pending",
            "gmail": gmail,
            "businessName": "TEST_Biz",
            "requestedPlan": plan,
        }

    def _create(self, client, payload):
        # PIN collisions with existing admins are possible — retry a few times.
        for _ in range(6):
            r = client.post(f"{BASE_URL}/api/users", json=payload)
            if r.status_code == 400 and "uses this password" in r.text:
                payload["pin"] = "".join(random.choice("0123456789") for _ in range(4))
                continue
            return r
        return r

    def test_trial_once_per_gmail(self, client):
        gmail = f"test_plan_{uuid.uuid4().hex[:8]}@gmail.com"
        r1 = self._create(client, self._payload(gmail, "trial"))
        assert r1.status_code == 200, r1.text
        u1 = r1.json()
        self.created.append(u1["id"])
        assert u1["requestedPlan"] == "trial"
        assert u1["status"] == "pending"
        # persisted
        got = [u for u in client.get(f"{BASE_URL}/api/users").json() if u["id"] == u1["id"]]
        assert got and got[0]["requestedPlan"] == "trial"
        # second trial w/ same gmail (different case) -> 400
        r2 = self._create(client, self._payload(gmail.upper(), "trial"))
        if r2.status_code == 200:
            self.created.append(r2.json()["id"])
        assert r2.status_code == 400
        assert "Free Trial was already used" in r2.json()["detail"]
        # paid plan with same gmail -> allowed
        r3 = self._create(client, self._payload(gmail, "yearly"))
        assert r3.status_code == 200, r3.text
        self.created.append(r3.json()["id"])
        assert r3.json()["requestedPlan"] == "yearly"
