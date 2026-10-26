# Iteration 85: retest of iteration-84 fixes — PATCH /users subscription field lockdown, rejected-user trial reuse
import os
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
STATE = {"uids": []}


def _rand_phone():
    return "9" + "".join(random.choice("0123456789") for _ in range(9))


def _mk_admin(plan, gmail):
    r = None
    for _ in range(6):
        body = {"name": "TEST_Fix85 User", "phone": _rand_phone(),
                "pin": "".join(random.choice("0123456789") for _ in range(4)),
                "role": "admin", "status": "pending", "gmail": gmail,
                "businessName": "TEST_Biz85", "requestedPlan": plan}
        r = requests.post(f"{API}/users", json=body)
        if r.status_code == 400 and "already uses this password" in r.text:
            continue
        break
    if r.status_code == 200:
        STATE["uids"].append(r.json()["id"])
    return r


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    _mongo.subscription_history.delete_many({"userId": {"$in": STATE["uids"]}})
    _mongo.users.delete_many({"name": "TEST_Fix85 User"})


# --- HIGH fix 1: PATCH /api/users/{uid} must not touch subscription fields ---
class TestPatchLockdown:
    @pytest.fixture(scope="class")
    def target(self):
        r = _mk_admin("six_months", f"test85_{random.randint(1, 10**8)}@gmail.com")
        assert r.status_code == 200, r.text
        u = r.json()
        # Assign a real plan via the proper endpoint so there's a baseline
        a = requests.post(f"{API}/users/{u['id']}/subscription", json={"action": "assign", "plan": "six_months"}, headers=SUPER)
        assert a.status_code == 200, a.text
        return a.json()

    @pytest.mark.parametrize("hdr", [RAVI, {}, SUPER], ids=["admin", "noheader", "super"])
    def test_patch_ignores_plan_dates(self, target, hdr):
        uid = target["id"]
        r = requests.patch(f"{API}/users/{uid}", headers=hdr, json={
            "subscriptionPlan": "yearly", "subscriptionStartAt": "2000-01-01T00:00:00Z",
            "subscriptionExpiresAt": "2099-01-01T00:00:00Z"})
        assert r.status_code == 200, r.text
        doc = _mongo.users.find_one({"id": uid})
        assert doc["subscriptionPlan"] == "six_months"
        assert doc["subscriptionExpiresAt"] == target["subscriptionExpiresAt"]
        assert doc["subscriptionStartAt"] == target["subscriptionStartAt"]

    @pytest.mark.parametrize("hdr", [RAVI, {}], ids=["admin", "noheader"])
    def test_patch_auto_disable_non_super_ignored(self, target, hdr):
        uid = target["id"]
        before = _mongo.users.find_one({"id": uid}).get("subscriptionAutoDisable")
        r = requests.patch(f"{API}/users/{uid}", headers=hdr, json={"subscriptionAutoDisable": not bool(before)})
        assert r.status_code == 200
        assert _mongo.users.find_one({"id": uid}).get("subscriptionAutoDisable") == before

    def test_patch_auto_disable_super_allowed(self, target):
        uid = target["id"]
        before = bool(_mongo.users.find_one({"id": uid}).get("subscriptionAutoDisable"))
        r = requests.patch(f"{API}/users/{uid}", headers=SUPER, json={"subscriptionAutoDisable": not before})
        assert r.status_code == 200
        assert bool(_mongo.users.find_one({"id": uid}).get("subscriptionAutoDisable")) == (not before)

    def test_patch_other_fields_still_work(self, target):
        uid = target["id"]
        r = requests.patch(f"{API}/users/{uid}", headers=SUPER, json={"businessName": "TEST_Biz85 Renamed", "subscriptionPlan": "trial"})
        assert r.status_code == 200
        doc = _mongo.users.find_one({"id": uid})
        assert doc["businessName"] == "TEST_Biz85 Renamed" and doc["subscriptionPlan"] == "six_months"


# --- Free trial: rejected registration without plan doesn't consume the trial ---
class TestTrialRejected:
    def test_rejected_without_plan_allows_trial(self):
        gmail = f"Test85_rej_{random.randint(1, 10**8)}@gmail.com"
        r1 = _mk_admin("trial", gmail)
        assert r1.status_code == 200, r1.text
        uid = r1.json()["id"]
        # Second trial with same gmail blocked while pending
        r2 = _mk_admin("trial", gmail.lower())
        assert r2.status_code == 400 and "Free Trial" in r2.text
        # Reject it
        rj = requests.patch(f"{API}/users/{uid}", headers=SUPER, json={"status": "rejected", "rejectionReason": "TEST"})
        assert rj.status_code == 200
        r3 = _mk_admin("trial", gmail.upper())
        assert r3.status_code == 200, r3.text
        # send-otp precheck should also accept
        o = requests.post(f"{API}/auth/register/send-otp", json={"gmail": gmail, "requestedPlan": "trial"})
        assert o.status_code == 400
        assert "Free Trial was already used" in o.text  # r3 now pending with trial → blocked again

    def test_rejected_with_assigned_trial_still_blocks(self):
        gmail = f"test85_rej2_{random.randint(1, 10**8)}@gmail.com"
        r1 = _mk_admin("trial", gmail)
        assert r1.status_code == 200
        uid = r1.json()["id"]
        a = requests.post(f"{API}/users/{uid}/subscription", json={"action": "assign", "plan": "trial"}, headers=SUPER)
        assert a.status_code == 200
        requests.patch(f"{API}/users/{uid}", headers=SUPER, json={"status": "rejected"})
        r2 = _mk_admin("trial", gmail)
        assert r2.status_code == 400 and "Free Trial" in r2.text
