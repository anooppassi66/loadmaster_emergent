# Iter 261: retest — super admin GET/PATCH business-settings with unknown/deleted/non-admin adminId must not create docs
import os, subprocess, json, time, uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
HELPER = "/app/backend/tests/iter260_helper.py"
SUFFIX = str(int(time.time()))[-6:]


def _h(*args):
    out = subprocess.check_output(["python", HELPER, *args], text=True)
    return json.loads(out.strip().splitlines()[-1])


def _rm(uid):
    subprocess.call(["python", "-c", (
        "import os;from pymongo import MongoClient;from dotenv import load_dotenv;"
        "load_dotenv('/app/backend/.env');db=MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']];"
        f"db.business_settings.delete_one({{'_id':'{uid}'}})")])


@pytest.fixture(scope="module")
def sa():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json().get('token') or r.json().get('sessionToken')}"})
    return s


# Unknown uid → blank defaults, nothing inserted
def test_get_unknown_admin_no_insert(sa):
    uid = f"TEST_unknown_{uuid.uuid4().hex[:8]}"
    r = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
    assert r.status_code == 200
    d = r.json()
    assert (d.get("businessName") or "") == "" and (d.get("address") or "") == ""
    assert "_id" not in d
    ex = _h("exists", uid)["exists"]
    if ex:
        _rm(uid)
    assert ex is False


# Deleted admin (create→GET→delete→GET twice) → no doc
def test_get_deleted_admin_twice_no_insert(sa):
    r = sa.post(f"{BASE_URL}/api/users", json={"name": "TEST_Del261", "phone": f"78{SUFFIX}61", "pin": "4321",
                                               "role": "admin", "status": "active", "businessName": "TEST_Del261 Biz",
                                               "businessType": "material_supplier"})
    assert r.status_code in (200, 201), r.text
    uid = r.json()["id"]
    assert sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid}).json()["businessName"] == "TEST_Del261 Biz"
    assert _h("exists", uid)["exists"] is True
    assert sa.delete(f"{BASE_URL}/api/users/{uid}").json().get("ok") is True
    assert _h("exists", uid)["exists"] is False
    for _ in range(2):
        g = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
        assert g.status_code == 200 and (g.json().get("businessName") or "") == ""
    ex = _h("exists", uid)["exists"]
    if ex:
        _rm(uid)
    assert ex is False


# Observational: PATCH with unknown adminId upserts an orphan (report only)
def test_patch_unknown_admin_upsert(sa):
    uid = f"TEST_unknownp_{uuid.uuid4().hex[:8]}"
    r = sa.patch(f"{BASE_URL}/api/business-settings", params={"adminId": uid}, json={"address": "TEST_x"})
    ex = _h("exists", uid)["exists"]
    if ex:
        _rm(uid)
    print("PATCH unknown adminId status", r.status_code, "created doc:", ex)
    assert ex is False, "PATCH ?adminId=<unknown> upserts orphan business_settings doc"
