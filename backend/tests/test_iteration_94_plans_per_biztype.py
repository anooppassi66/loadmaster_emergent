# Iteration 94: Subscription Plans per Business Type (vehicle_owner / material_supplier / both)
import os
import uuid

import pytest
import requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')
    return None


BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL")
            or _env("/app/frontend/.env", "EXPO_BACKEND_URL")).rstrip("/")
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
SUPER_ID = "s1"
TAG = uuid.uuid4().hex[:6]
PHONES = ["9555500941", "9555500942", "9555500943", "9555500944"]
BIZ = ("vehicle_owner", "material_supplier", "both")
ORIG_KEYS = {
    "both": ["trial", "six_months", "yearly"],
    "vehicle_owner": ["vehicle_owner_trial", "vehicle_owner_six_months", "vehicle_owner_yearly"],
    "material_supplier": ["material_supplier_trial", "material_supplier_six_months", "material_supplier_yearly"],
}
ORIG_PRICE = {"trial": 0, "six_months": 2499, "yearly": 4499}
CREATED_PLAN_KEYS = []


def H(uid=SUPER_ID):
    return {"X-User-Id": uid, "Content-Type": "application/json"}


def _plans(**params):
    r = requests.get(f"{BASE_URL}/api/subscription-plans", params=params, headers=H(), timeout=20)
    assert r.status_code == 200, r.text
    return r.json()["plans"]


def _by_key():
    return {p["key"]: p for p in _plans(all="true")}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    snapshot = {k: {"price": p["price"], "recommended": p.get("recommended", False), "enabled": p.get("enabled")}
                for k, p in _by_key().items()}
    yield
    for k, s in snapshot.items():
        db.subscription_plans.update_one({"key": k}, {"$set": s})
    if CREATED_PLAN_KEYS:
        db.subscription_plans.delete_many({"key": {"$in": CREATED_PLAN_KEYS}})
    ids = [u["id"] for u in db.users.find({"phoneNorm": {"$in": PHONES}})]
    db.users.delete_many({"$or": [{"phoneNorm": {"$in": PHONES}}, {"phone": {"$in": PHONES}}]})
    db.subscription_history.delete_many({"userId": {"$in": ids}})
    db.trial_registry.delete_many({"$or": [{"userId": {"$in": ids}}, {"phone": {"$in": PHONES}}]})


# Listing / filtering
class TestPlanListing:
    def test_all_plans_have_business_type(self):
        plans = _plans(all="true")
        originals = [p for p in plans if any(p["key"] in v for v in ORIG_KEYS.values())]
        assert len(originals) == 9, [p["key"] for p in plans]
        for p in plans:
            assert p.get("businessType") in BIZ, p

    def test_public_list_9_enabled(self):
        plans = _plans()
        keys = {p["key"] for p in plans}
        for v in ORIG_KEYS.values():
            for k in v:
                assert k in keys

    @pytest.mark.parametrize("bt", BIZ)
    def test_filter_by_business_type(self, bt):
        plans = _plans(businessType=bt)
        assert plans, bt
        assert all(p["businessType"] == bt for p in plans)
        assert set(ORIG_KEYS[bt]).issubset({p["key"] for p in plans})

    def test_original_prices(self):
        by = _by_key()
        for bt, keys in ORIG_KEYS.items():
            for k in keys:
                base = k.replace("vehicle_owner_", "").replace("material_supplier_", "")
                assert by[k]["price"] == ORIG_PRICE[base], (k, by[k]["price"])


# Independent editing per Business Type
class TestPlanIndependence:
    def test_patch_price_isolated(self):
        r = requests.patch(f"{BASE_URL}/api/subscription-plans/vehicle_owner_six_months",
                           json={"price": 1999}, headers=H(), timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["price"] == 1999
        by = _by_key()
        assert by["vehicle_owner_six_months"]["price"] == 1999
        assert by["material_supplier_six_months"]["price"] == 2499
        assert by["six_months"]["price"] == 2499
        # restore
        r = requests.patch(f"{BASE_URL}/api/subscription-plans/vehicle_owner_six_months",
                           json={"price": 2499}, headers=H(), timeout=20)
        assert r.status_code == 200 and r.json()["price"] == 2499

    def test_recommended_scoped_to_business_type(self):
        by = _by_key()
        before_other = {k: p.get("recommended") for k, p in by.items() if p["businessType"] != "material_supplier"}
        r = requests.patch(f"{BASE_URL}/api/subscription-plans/material_supplier_yearly",
                           json={"recommended": True}, headers=H(), timeout=20)
        assert r.status_code == 200, r.text
        by2 = _by_key()
        ms_rec = [k for k, p in by2.items() if p["businessType"] == "material_supplier" and p.get("recommended")]
        assert ms_rec == ["material_supplier_yearly"], ms_rec
        after_other = {k: p.get("recommended") for k, p in by2.items() if p["businessType"] != "material_supplier"}
        assert before_other == after_other

    def test_create_plan_in_type(self):
        r = requests.post(f"{BASE_URL}/api/subscription-plans", headers=H(), timeout=20, json={
            "name": f"TEST_Plan_{TAG}", "businessType": "vehicle_owner", "price": 999,
            "durationValue": 3, "durationUnit": "months"})
        assert r.status_code == 200, r.text
        d = r.json()
        CREATED_PLAN_KEYS.append(d["key"])
        assert d["businessType"] == "vehicle_owner"
        assert d["key"].startswith("vehicle_owner_")
        assert d["days"] == 90
        assert d["key"] in {p["key"] for p in _plans(businessType="vehicle_owner")}
        assert d["key"] not in {p["key"] for p in _plans(businessType="material_supplier")}
        assert d["key"] not in {p["key"] for p in _plans(businessType="both")}

    def test_create_plan_invalid_type(self):
        r = requests.post(f"{BASE_URL}/api/subscription-plans", headers=H(), timeout=20,
                          json={"name": f"TEST_Bad_{TAG}", "businessType": "xyz", "price": 1})
        assert r.status_code == 400

    def test_create_plan_non_super_forbidden(self):
        admin = db.users.find_one({"role": "admin", "status": "active"}) or {}
        if not admin:
            pytest.skip("no admin")
        r = requests.post(f"{BASE_URL}/api/subscription-plans", headers=H(admin["id"]), timeout=20,
                          json={"name": f"TEST_NS_{TAG}", "businessType": "both", "price": 1})
        assert r.status_code == 403


# Users: requestedPlan must match businessType
class TestUserPlanMatching:
    def _create(self, phone, pin, **extra):
        body = {"name": f"TEST_admin_{TAG}", "phone": phone, "pin": pin, "role": "admin",
                "createdBy": SUPER_ID, "securityQuestion": "Q?", "securityAnswer": "x", "status": "active",
                "businessName": f"TEST Biz {TAG} {phone}"}
        body.update(extra)
        return requests.post(f"{BASE_URL}/api/users", json=body, headers=H(), timeout=20)

    def test_mismatched_plan_rejected(self):
        r = self._create(PHONES[0], "7419", businessType="vehicle_owner",
                         requestedPlan="material_supplier_six_months", gmail=f"test_a_{TAG}@example.com")
        assert r.status_code == 400, r.text
        assert "Business Type" in r.text

    def test_both_plan_for_vehicle_owner_rejected(self):
        r = self._create(PHONES[1], "7429", businessType="vehicle_owner", requestedPlan="six_months",
                         gmail=f"test_b_{TAG}@example.com")
        assert r.status_code == 400, r.text

    def test_matching_plan_saved(self):
        r = self._create(PHONES[2], "7439", businessType="material_supplier",
                         requestedPlan="material_supplier_yearly", gmail=f"test_c_{TAG}@example.com")
        assert r.status_code == 200, r.text
        d = r.json()
        u = db.users.find_one({"id": d["id"]})
        assert u["requestedPlan"] == "material_supplier_yearly"
        assert u["requestedPlanBusinessType"] == "material_supplier"
        assert u["requestedPlanPrice"] == 4499
        assert u["requestedPlanDays"] == 365
        assert u["requestedPlanName"]
        assert u["businessType"] == "material_supplier"
