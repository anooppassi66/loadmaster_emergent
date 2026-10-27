# Iteration 102: Paid plan at Registration -> Razorpay payment link
# (register-link / register-status / all-orders) + idempotent activation.
import os  # run with -n0 (module-level STATE shared across ordered tests)
import random
import time
import uuid

import pytest
import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')
    return None


BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
TAG = uuid.uuid4().hex[:6]
SFX = str(int(time.time()))[-4:]
PHONES = [f"94440{i}{SFX}" for i in range(1, 5)]
SA_PHONE, SA_PIN, SA_DEVICE = "9666888937", "1111", "e2e-test-device-1"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
STATE = {}


def _create_pending(i, plan, pin):
    body = {
        "name": f"TEST_Pay {TAG} {i}", "role": "admin", "status": "pending",
        "phone": PHONES[i], "gmail": f"test{TAG}{i}@gmail.com", "pin": pin,
        "businessName": f"TEST PayBiz {TAG} {i}", "businessType": "vehicle_owner",
        "requestedPlan": plan,
    }
    r = requests.post(f"{API}/users", json=body, timeout=20)
    assert r.status_code in (200, 201), r.text
    return r.json()


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    ids = [u["id"] for u in db.users.find({"phoneNorm": {"$in": PHONES}})]
    db.billing_orders.delete_many({"userId": {"$in": ids}})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.business_settings.delete_many({"_id": {"$in": ids}})
    db.trial_registry.delete_many({"userId": {"$in": ids}})
    db.users.delete_many({"id": {"$in": ids}})


# --- register-link ---------------------------------------------------------
class TestRegisterLink:
    def test_link_for_pending_paid_admin(self):
        pin = f"{random.randint(1000, 9999)}"
        u = _create_pending(0, "vehicle_owner_six_months", pin)
        assert u.get("status") == "pending"
        STATE["pin0"] = pin
        r = requests.post(f"{API}/billing/register-link", json={"phone": PHONES[0], "pin": pin}, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["orderId"] and "rzp.io" in (d["url"] or "")
        assert float(d["amount"]) == 3999.0
        assert d["planName"] == "6 Months"
        STATE["order0"] = d["orderId"]
        o = db.billing_orders.find_one({"id": d["orderId"]})
        assert o["amountPaise"] == 399900 and o["days"] in (180, 182) and o["status"] == "created"

    def test_wrong_pin_401(self):
        r = requests.post(f"{API}/billing/register-link", json={"phone": PHONES[0], "pin": "0000" if STATE.get("pin0") != "0000" else "0001"}, timeout=20)
        assert r.status_code == 401

    def test_unknown_phone_401(self):
        r = requests.post(f"{API}/billing/register-link", json={"phone": "9000099999", "pin": "1234"}, timeout=20)
        assert r.status_code == 401

    def test_active_account_400(self):
        r = requests.post(f"{API}/billing/register-link", json={"phone": RAVI_PHONE, "pin": RAVI_PIN}, timeout=20)
        assert r.status_code == 400
        assert "already active" in r.text

    def test_free_plan_400(self):
        # Free trial at registration auto-activates -> 400 either way (active or free)
        pin = f"{random.randint(1000, 9999)}"
        u = _create_pending(1, "vehicle_owner_trial", pin)
        r = requests.post(f"{API}/billing/register-link", json={"phone": PHONES[1], "pin": pin}, timeout=20)
        assert r.status_code == 400, f"{u.get('status')} {r.text}"


# --- register-status -------------------------------------------------------
class TestRegisterStatus:
    def test_status_created(self):
        r = requests.get(f"{API}/billing/register-status/{STATE['order0']}", timeout=30)
        assert r.status_code == 200
        assert r.json() == {"status": "created", "planName": "6 Months"}
        assert db.users.find_one({"phoneNorm": PHONES[0]})["status"] == "pending"

    def test_status_unknown_404(self):
        r = requests.get(f"{API}/billing/register-status/nope-{TAG}", timeout=20)
        assert r.status_code == 404

    def test_retry_creates_new_order(self):
        r = requests.post(f"{API}/billing/register-link", json={"phone": PHONES[0], "pin": STATE["pin0"]}, timeout=30)
        assert r.status_code == 200
        assert r.json()["orderId"] != STATE["order0"]


# --- all-orders (super admin monitoring) -----------------------------------
class TestAllOrders:
    def test_anonymous_403(self):
        r = requests.get(f"{API}/billing/all-orders", timeout=20)
        assert r.status_code == 403

    def test_admin_403(self):
        s = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN}, timeout=20).json()
        r = requests.get(f"{API}/billing/all-orders", headers={"Authorization": f"Bearer {s['sessionToken']}"}, timeout=20)
        assert r.status_code == 403

    def test_super_admin_lists(self):
        s = requests.post(f"{API}/signin", json={"phone": SA_PHONE, "pin": SA_PIN, "deviceId": SA_DEVICE}, timeout=20).json()
        r = requests.get(f"{API}/billing/all-orders", headers={"Authorization": f"Bearer {s['sessionToken']}"}, timeout=20)
        assert r.status_code == 200
        items = r.json()["items"]
        row = next(i for i in items if i["orderId"] == STATE["order0"])
        for k in ("userName", "phone", "businessName", "plan", "amount", "status", "transactionId", "startAt", "expiresAt", "createdAt"):
            assert k in row
        assert row["businessName"].startswith("TEST PayBiz") and row["amount"] == 3999.0 and row["status"] == "created"
