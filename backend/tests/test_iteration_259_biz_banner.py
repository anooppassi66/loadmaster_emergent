# Iter 259: "Complete your business details" banner root-cause fix — business_settings.businessName sync/self-heal
import os, subprocess, json, time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
HELPER = "/app/backend/tests/iter259_biz_banner_helper.py"
SUFFIX = str(int(time.time()))[-6:]


def _missing(s):
    out = []
    if not (s.get("businessName") or "").strip():
        out.append("Business Name")
    if not (s.get("address") or "").strip():
        out.append("Address")
    if s.get("gstRegistered") is not False and not (s.get("gstin") or "").strip():
        out.append("GSTIN")
    return out


def _mint(phone):
    out = subprocess.check_output(["python", HELPER, "mint", phone], text=True)
    return json.loads(out.strip().splitlines()[-1])


def _sess(token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def sa():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    tok = r.json().get("token") or r.json().get("sessionToken")
    assert tok
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def created(sa):
    ids = {"users": [], "customers": []}
    yield ids
    for cid in ids["customers"]:
        sa.delete(f"{BASE_URL}/api/customers/{cid}")
    for uid in ids["users"]:
        sa.delete(f"{BASE_URL}/api/users/{uid}")


# Existing real admins — settings name present, no banner
class TestExistingAdmins:
    def test_gsm1_settings_have_business_name(self):
        m = _mint("9666666669")
        r = _sess(m["token"]).get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["businessName"] == "Gsm1"
        assert "_id" not in d
        assert _missing(d) == []

    def test_task_settings_complete(self):
        r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
        assert r.status_code == 200, r.text
        tok = r.json().get("token") or r.json().get("sessionToken")
        d = _sess(tok).get(f"{BASE_URL}/api/business-settings").json()
        assert (d.get("businessName") or "").strip()
        assert _missing(d) == []

    def test_super_admin_all_tenants_singleton(self, sa):
        r = sa.get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 200
        assert "_id" not in r.json()


# Super admin manual admin creation syncs businessName → business_settings
@pytest.mark.parametrize("btype,phone_tail", [("material_supplier", "1"), ("vehicle_owner", "2")])
class TestSuperAdminCreatesAdmin:
    def test_create_admin_and_settings_name(self, sa, created, btype, phone_tail):
        phone = f"78{SUFFIX}0{phone_tail}"
        name = f"TEST_Biz_{btype}_{SUFFIX}"
        r = sa.post(f"{BASE_URL}/api/users", json={
            "name": f"TEST_Admin_{btype}", "phone": phone, "pin": "4321", "role": "admin",
            "status": "active", "businessName": name, "businessType": btype,
        })
        assert r.status_code in (200, 201), r.text
        uid = r.json()["id"]
        created["users"].append(uid)
        # super admin scoped to that tenant
        g = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
        assert g.status_code == 200, g.text
        d = g.json()
        assert d["businessName"] == name
        assert "Business Name" not in _missing(d)
        assert "Address" in _missing(d)
        # admin's own session
        m = _mint(phone)
        s = _sess(m["token"])
        d2 = s.get(f"{BASE_URL}/api/business-settings").json()
        assert d2["businessName"] == name
        assert _missing(d2) == (["Address", "GSTIN"] if d2.get("gstRegistered") is not False else ["Address"])
        # Complete via PATCH → nothing missing
        p = s.patch(f"{BASE_URL}/api/business-settings", json={"address": "TEST_ addr 1", "gstin": "36ABCDE1234F1Z5"})
        assert p.status_code == 200, p.text
        d3 = s.get(f"{BASE_URL}/api/business-settings").json()
        assert d3["businessName"] == name and d3["address"] == "TEST_ addr 1"
        assert _missing(d3) == []


# Self-heal: settings row exists with empty name → GET copies owner's businessName and persists
class TestSelfHeal:
    def test_self_heal_empty_name(self, sa, created):
        phone = f"78{SUFFIX}03"
        name = f"TEST_Heal_{SUFFIX}"
        r = sa.post(f"{BASE_URL}/api/users", json={
            "name": "TEST_Heal", "phone": phone, "pin": "4321", "role": "admin",
            "status": "active", "businessName": name, "businessType": "material_supplier",
        })
        assert r.status_code in (200, 201), r.text
        uid = r.json()["id"]
        created["users"].append(uid)
        # Simulate the legacy bug: blank the settings name directly in DB
        subprocess.check_call(["python", "-c", (
            "import asyncio,os;from pymongo import MongoClient as AsyncIOMotorClient;from dotenv import load_dotenv;"
            "load_dotenv('/app/backend/.env');db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']];"
            f"(db.business_settings.update_one({{'_id':'{uid}'}},{{'$set':{{'businessName':''}}}}))")])
        m = _mint(phone)
        d = _sess(m["token"]).get(f"{BASE_URL}/api/business-settings").json()
        assert d["businessName"] == name
        # persisted: super-admin view sees it too
        d2 = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid}).json()
        assert d2["businessName"] == name

    def test_fresh_seed_uses_owner_name(self, sa, created):
        phone = f"78{SUFFIX}04"
        name = f"TEST_Seed_{SUFFIX}"
        r = sa.post(f"{BASE_URL}/api/users", json={
            "name": "TEST_Seed", "phone": phone, "pin": "4321", "role": "admin",
            "status": "active", "businessName": name, "businessType": "vehicle_owner",
        })
        uid = r.json()["id"]
        created["users"].append(uid)
        subprocess.check_call(["python", "-c", (
            "import asyncio,os;from pymongo import MongoClient as AsyncIOMotorClient;from dotenv import load_dotenv;"
            "load_dotenv('/app/backend/.env');db=AsyncIOMotorClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']];"
            f"(db.business_settings.delete_one({{'_id':'{uid}'}}))")])
        d = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid}).json()
        assert d["businessName"] == name
        assert d.get("address", "") == ""


# Super admin creating a customer doesn't touch any business_settings
class TestCustomerNoEffect:
    def test_customer_create_no_settings_change(self, sa, created):
        before_s = sa.get(f"{BASE_URL}/api/business-settings").json()
        before_gsm = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": "mw0sqzxu-t38yjhe"}).json()
        r = sa.post(f"{BASE_URL}/api/customers", json={
            "name": f"TEST_Cust_{SUFFIX}", "phone": "7800000999", "address": "TEST cust addr",
            "gstin": "36AAAAA0000A1Z5", "adminId": "mw0sqzxu-t38yjhe", "ledgerName": "TEST_CustLedger",
        })
        assert r.status_code in (200, 201), r.text
        created["customers"].append(r.json()["id"])
        after_s = sa.get(f"{BASE_URL}/api/business-settings").json()
        after_gsm = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": "mw0sqzxu-t38yjhe"}).json()
        for k in ("businessName", "address", "gstin"):
            assert before_s.get(k) == after_s.get(k)
            assert before_gsm.get(k) == after_gsm.get(k)
        assert after_gsm["businessName"] == "Gsm1"
