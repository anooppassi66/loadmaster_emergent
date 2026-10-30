# Iteration 174: Business Type lock + paid Business Upgrade (quote, link, activation, self-PATCH lock)
import asyncio
import math
import os
import random
import sys
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import httpx
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
DEV = "e2e-test-device-1"
CREATED = []
RZP_LINKS = []  # real Razorpay links created -> cancelled in teardown

sys.path.insert(0, "/app/backend")


def _rand(n=8):
    return "".join(random.choice("0123456789") for _ in range(n))


def iso(dt):
    return dt.isoformat()


def default_perms(bt):
    off = {"canCreateBill"}
    if bt == "material_supplier":
        off |= {"canAccessVehicles", "canAccessDrivers", "canAddVehicle", "canAddDriver", "canMarkAttendance"}
    keys = ("canAddCustomer", "canAddVehicle", "canAddDriver", "canAddExpense", "canMarkAttendance", "canCreateBill",
            "canAccessCustomers", "canAccessTrips", "canAccessDrivers", "canAccessVehicles", "canAccessMaterials",
            "canAccessPayments", "canAccessExpenses", "canAccessReports", "canAccessQuotesInvoices",
            "canManageSupervisors", "canViewDashboardAnalytics", "canEditBranding")
    return {k: k not in off for k in keys}


def make_admin(bt="vehicle_owner", price=1000.0, days=180, exp_delta=timedelta(days=90) - timedelta(hours=1),
               perms=None, **extra):
    uid = "TEST_" + uuid.uuid4().hex[:12]
    phone = "71" + _rand(8)
    now = datetime.now(timezone.utc)
    doc = {
        "id": uid, "name": "TEST_Upgrade Admin", "phone": phone, "phoneNorm": phone, "role": "admin",
        "status": "active", "pinHash": bcrypt.hashpw(b"4321", bcrypt.gensalt(rounds=10)).decode(),
        "businessName": "TEST_UpgradeBiz", "businessType": bt, "permissions": perms or default_perms(bt),
        "subscriptionPlan": f"{bt}_six_months", "subscriptionPlanName": "TEST 6 Months",
        "subscriptionPrice": price, "subscriptionDays": days,
        "subscriptionStartAt": iso(now - timedelta(days=days) + exp_delta),
        "subscriptionExpiresAt": iso(now + exp_delta), "createdAt": iso(now), "disabled": False,
        **extra,
    }
    db.users.insert_one(dict(doc))
    CREATED.append(uid)
    return doc


def signin(phone, pin):
    return requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": DEV})


_TOK = {}


def token(u):
    # iter175: billing endpoints need the signed-in session token (PIN 4321 seeded in make_admin)
    if u["id"] not in _TOK:
        r = signin(u["phone"], "4321")
        assert r.status_code == 200 and r.json().get("sessionToken"), r.text
        _TOK[u["id"]] = r.json()["sessionToken"]
    return _TOK[u["id"]]


def h(u, tok=None):
    hd = {"X-User-Id": u["id"]}
    tok = tok or token(u)
    hd["Authorization"] = f"Bearer {tok}"
    return hd


def quote(u):
    r = requests.get(f"{API}/billing/upgrade-quote", headers=h(u))
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    kid, sec = (os.environ.get("RAZORPAY_KEY_ID") or "").strip(), (os.environ.get("RAZORPAY_KEY_SECRET") or "").strip()
    for o in db.billing_orders.find({"userId": {"$in": CREATED}}):
        if o.get("status") == "created" and str(o.get("linkId", "")).startswith("plink_") and kid:
            try:
                cr = httpx.post(f"https://api.razorpay.com/v1/payment_links/{o['linkId']}/cancel", auth=(kid, sec), timeout=15)
                print(f"\nRZP cancel {o['linkId']} -> {cr.status_code} {cr.json().get('status')}")
            except Exception as e:
                print("RZP cancel error", e)
    print("\nRZP orders at teardown:", [(o.get('linkId'), o.get('status')) for o in db.billing_orders.find({"userId": {"$in": CREATED}})])
    for uid in CREATED:
        for c in ("subscription_history", "billing_orders", "signin_events", "trial_registry"):
            db[c].delete_many({"userId": uid})
        db.sessions.delete_many({"uid": uid})
        db.business_settings.delete_one({"_id": uid})
        db.users.delete_one({"id": uid})


@pytest.fixture(scope="module")
def sa_token():
    r = signin("9666888937", "1111")
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip("super admin login failed")
    return r.json()["sessionToken"]


def both_plans():
    rows = list(db.subscription_plans.find({"enabled": True, "businessType": "both"}))
    unit = {"days": 1, "weeks": 7, "months": 30, "years": 365}
    out = []
    for r in rows:
        if float(r.get("price") or 0) > 0:
            out.append((int(r.get("durationValue") or 0) * unit.get(r.get("durationUnit") or "", 0), float(r["price"]), r))
    return out


def expected_amount(price_now, total, remaining):
    tgt = min(both_plans(), key=lambda t: abs(t[0] - total))
    return tgt, max(0, math.ceil((tgt[1] - price_now) * remaining / total))


# --- Quote ---
class TestQuote:
    def test_both_already_upgraded(self):
        q = quote(make_admin("both"))
        assert q["eligible"] is False and q["reason"] == "already_upgraded"

    def test_trial_not_eligible(self):
        q = quote(make_admin("vehicle_owner", price=0, days=60))
        assert q["eligible"] is False and q["reason"] == "trial"

    def test_expired_not_eligible(self):
        q = quote(make_admin("material_supplier", price=1500, exp_delta=-timedelta(days=2)))
        assert q["eligible"] is False and q["reason"] == "expired"

    def test_vo_paid_prorata(self):
        q = quote(make_admin("vehicle_owner", price=1000, days=180))
        tgt, amt = expected_amount(1000, 180, q["remainingDays"])
        assert q["remainingDays"] == 90
        assert q["eligible"] is True and q["amount"] == amt and q["targetPrice"] == tgt[1]
        assert q["fromType"] == "vehicle_owner" and q["toType"] == "both" and q["totalDays"] == 180

    def test_ms_yearly_prorata(self):
        q = quote(make_admin("material_supplier", price=2000, days=365, exp_delta=timedelta(days=200) - timedelta(hours=1)))
        tgt, amt = expected_amount(2000, 365, 200)
        assert q["remainingDays"] == 200 and q["amount"] == amt and q["eligible"] is True, q
        assert q["targetPlanKey"] == tgt[2]["key"]

    def test_real_vo_price_pricing_reason(self):
        # Current DB: VO 6mo = 3999 > Both 6mo = 2499 -> pricing
        vo = db.subscription_plans.find_one({"key": "vehicle_owner_six_months"})
        q = quote(make_admin("vehicle_owner", price=float(vo["price"]), days=180))
        tgt, amt = expected_amount(float(vo["price"]), 180, q["remainingDays"])
        if amt < 1:
            assert q["eligible"] is False and q["reason"] == "pricing"
        else:
            assert q["eligible"] is True and q["amount"] == amt

    def test_real_ms_price_pricing_reason(self):
        ms = db.subscription_plans.find_one({"key": "material_supplier_six_months"})
        q = quote(make_admin("material_supplier", price=float(ms["price"]), days=180))
        tgt, amt = expected_amount(float(ms["price"]), 180, q["remainingDays"])
        assert (q["eligible"] is False and q["reason"] == "pricing") if amt < 1 else q["amount"] == amt

    def test_no_identity_401(self):
        r = requests.get(f"{API}/billing/upgrade-quote")
        assert r.status_code == 401, r.text


# --- iter175: session token required on money endpoints ---
class TestSessionRequired:
    def test_x_user_id_only_401_all(self):
        u = make_admin("vehicle_owner", price=1000, days=180)
        xo = {"X-User-Id": u["id"]}
        assert requests.get(f"{API}/billing/upgrade-quote", headers=xo).status_code == 401
        assert requests.post(f"{API}/billing/upgrade-link", headers=xo, json={}).status_code == 401
        r = requests.post(f"{API}/billing/create-link", headers=xo, json={"plan": "vehicle_owner_six_months"})
        assert r.status_code == 401, r.text
        assert db.billing_orders.count_documents({"userId": u["id"]}) == 0

    def test_bearer_of_other_user_401(self):
        victim, attacker = make_admin("vehicle_owner", price=1000, days=180), make_admin("material_supplier", price=1000)
        hd = {"X-User-Id": victim["id"], "Authorization": f"Bearer {token(attacker)}"}
        assert requests.get(f"{API}/billing/upgrade-quote", headers=hd).status_code == 401
        assert requests.post(f"{API}/billing/upgrade-link", headers=hd, json={}).status_code == 401
        assert requests.post(f"{API}/billing/create-link", headers=hd, json={"plan": "vehicle_owner_six_months"}).status_code == 401
        assert db.billing_orders.count_documents({"userId": {"$in": [victim["id"], attacker["id"]]}}) == 0

    def test_bearer_only_and_bad_token_401(self):
        u = make_admin("vehicle_owner", price=1000, days=180)
        assert requests.get(f"{API}/billing/upgrade-quote", headers={"Authorization": f"Bearer {token(u)}"}).status_code == 401
        bad = {"X-User-Id": u["id"], "Authorization": "Bearer " + "x" * 48}
        assert requests.get(f"{API}/billing/upgrade-quote", headers=bad).status_code == 401

    def test_renewal_create_link_with_session(self):
        # Razorpay LIVE: link cancelled in teardown, never paid
        u = make_admin("vehicle_owner", price=1000, days=180)
        plan = db.subscription_plans.find_one({"enabled": True, "businessType": "vehicle_owner", "price": {"$gt": 0}})
        if not plan:
            pytest.skip("no paid VO plan")
        r = requests.post(f"{API}/billing/create-link", headers=h(u), json={"plan": plan["key"]})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["url"] and d["orderId"]
        o = db.billing_orders.find_one({"id": d["orderId"]})
        assert o["status"] == "created" and o["price"] == float(plan["price"]) and o.get("kind") != "upgrade"
        assert str(o["linkId"]).startswith("plink_")

    def test_renewal_upgraded_user_type_mismatch(self):
        u = make_admin("both", price=2499, days=180)
        vo = db.subscription_plans.find_one({"enabled": True, "businessType": "vehicle_owner", "price": {"$gt": 0}})
        r = requests.post(f"{API}/billing/create-link", headers=h(u), json={"plan": vo["key"]})
        assert r.status_code == 400 and "Business Type" in r.text


# --- Upgrade link (Razorpay LIVE: links are cancelled in teardown, never paid) ---
class TestLink:
    def test_non_eligible_400(self):
        for u, frag in ((make_admin("both"), "already upgraded"), (make_admin("vehicle_owner", price=0), "Free Trial")):
            r = requests.post(f"{API}/billing/upgrade-link", headers=h(u), json={})
            assert r.status_code == 400 and frag in r.text, r.text

    def test_eligible_creates_order_and_cancels_only_upgrade(self):
        u = make_admin("vehicle_owner", price=1000, days=180)
        now = datetime.now(timezone.utc).isoformat()
        db.billing_orders.insert_many([
            {"id": "TEST_ren_" + u["id"], "userId": u["id"], "plan": "x", "planName": "x", "price": 1, "days": 30,
             "amountPaise": 100, "linkId": "TEST_fake_ren", "status": "created", "createdAt": now},
            {"id": "TEST_upg_" + u["id"], "userId": u["id"], "plan": "x", "planName": "x", "price": 1, "days": 0,
             "amountPaise": 100, "linkId": "TEST_fake_upg", "status": "created", "createdAt": now, "kind": "upgrade"},
        ])
        q = quote(u)
        r = requests.post(f"{API}/billing/upgrade-link", headers=h(u), json={})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["amount"] == q["amount"] and d["url"]
        o = db.billing_orders.find_one({"id": d["orderId"]})
        assert o["kind"] == "upgrade" and o["toBusinessType"] == "both" and o["days"] == 0
        assert o["price"] == q["amount"] and o["amountPaise"] == q["amount"] * 100 and o["status"] == "created"
        assert db.billing_orders.find_one({"id": "TEST_upg_" + u["id"]})["status"] == "cancelled"
        assert db.billing_orders.find_one({"id": "TEST_ren_" + u["id"]})["status"] == "created"
        # 2nd call cancels the first real upgrade link
        r2 = requests.post(f"{API}/billing/upgrade-link", headers=h(u), json={})
        assert r2.status_code == 200
        assert db.billing_orders.find_one({"id": d["orderId"]})["status"] == "cancelled"
        assert db.billing_orders.find_one({"id": "TEST_ren_" + u["id"]})["status"] == "created"
        # user unchanged until payment
        assert db.users.find_one({"id": u["id"]})["businessType"] == "vehicle_owner"


# --- Activation (simulated, no payment) ---
class TestActivation:
    def test_activate_upgrade_once(self):
        perms = default_perms("material_supplier")
        perms["canAccessReports"] = False  # SA-customised toggle must be preserved
        perms["canCreateBill"] = True
        u = make_admin("material_supplier", price=2000, days=365, perms=perms)
        oid = "TEST_act_" + u["id"]
        db.billing_orders.insert_one({"id": oid, "userId": u["id"], "plan": "yearly", "planName": "Business Upgrade → Yearly",
                                      "price": 1370.0, "days": 0, "amountPaise": 137000, "linkId": "TEST_fake",
                                      "status": "created", "createdAt": u["createdAt"], "kind": "upgrade",
                                      "toBusinessType": "both"})
        import server  # noqa

        async def run():
            await server._activate_order_once(oid, "pay_TEST1")
            await server._activate_order_once(oid, "pay_TEST2")
        asyncio.run(run())
        d = db.users.find_one({"id": u["id"]})
        assert d["businessType"] == "both"
        for k in ("canAccessVehicles", "canAccessDrivers", "canAddVehicle", "canAddDriver", "canMarkAttendance"):
            assert d["permissions"][k] is True, k
        assert d["permissions"]["canAccessReports"] is False and d["permissions"]["canCreateBill"] is True
        assert d["subscriptionExpiresAt"] == u["subscriptionExpiresAt"]
        assert d["subscriptionStartAt"] == u["subscriptionStartAt"]
        assert d["subscriptionPrice"] == 2000 and d["subscriptionDays"] == 365 and d["subscriptionPlan"] == u["subscriptionPlan"]
        hist = list(db.subscription_history.find({"userId": u["id"]}))
        assert len(hist) == 1 and hist[0]["action"] == "upgrade" and hist[0]["days"] == 0
        o = db.billing_orders.find_one({"id": oid})
        assert o["status"] == "activated" and o["paymentId"] == "pay_TEST1"
        # quote now -> already upgraded
        assert quote(u)["reason"] == "already_upgraded"


# --- Business Type lock ---
class TestTypeLock:
    def test_self_patch_ignored_even_in_setup(self):
        u = make_admin("vehicle_owner", needsBusinessSetup=True)
        s = signin(u["phone"], "4321")
        assert s.status_code == 200, s.text
        tok = s.json()["sessionToken"]
        perms_before = db.users.find_one({"id": u["id"]})["permissions"]
        r = requests.patch(f"{API}/users/{u['id']}", headers=h(u, tok),
                           json={"businessType": "both", "name": "TEST_Renamed", "needsBusinessSetup": False})
        assert r.status_code == 200, r.text
        d = db.users.find_one({"id": u["id"]})
        assert d["businessType"] == "vehicle_owner" and d["permissions"] == perms_before
        assert d["name"] == "TEST_Renamed" and d["needsBusinessSetup"] is False

    def test_super_admin_can_change(self, sa_token):
        u = make_admin("material_supplier")
        r = requests.patch(f"{API}/users/{u['id']}", headers={"Authorization": f"Bearer {sa_token}"},
                           json={"businessType": "both"})
        assert r.status_code == 200, r.text
        d = db.users.find_one({"id": u["id"]})
        assert d["businessType"] == "both" and d["permissions"]["canAccessVehicles"] is True
