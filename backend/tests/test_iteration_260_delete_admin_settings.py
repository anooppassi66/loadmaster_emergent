# Iter 260: delete admin → business_settings removed; supervisor/driver delete keeps settings; startup orphan purge
import os, subprocess, json, time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
HELPER = "/app/backend/tests/iter260_helper.py"
SUFFIX = str(int(time.time()))[-6:]


def _h(*args):
    out = subprocess.check_output(["python", HELPER, *args], text=True)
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
    s.headers.update({"Authorization": f"Bearer {tok}"})
    yield s
    subprocess.call(["python", HELPER, "cleanup"])


@pytest.fixture(scope="module")
def created(sa):
    ids = []
    yield ids
    for uid in reversed(ids):
        sa.delete(f"{BASE_URL}/api/users/{uid}")


def _mk_admin(sa, created, tail, name):
    phone = f"77{SUFFIX}{tail}"
    r = sa.post(f"{BASE_URL}/api/users", json={
        "name": f"TEST_Admin_{tail}", "phone": phone, "pin": "4321", "role": "admin",
        "status": "active", "businessName": name, "businessType": "material_supplier",
    })
    assert r.status_code in (200, 201), r.text
    uid = r.json()["id"]
    created.append(uid)
    return uid, phone


# Startup purge: no orphan business_settings remain (singleton kept)
class TestOrphanPurge:
    def test_no_orphans(self):
        d = _h("orphans")
        assert d["orphans"] == [], d

    def test_singleton_kept(self, sa):
        r = sa.get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 200
        assert (r.json().get("businessName") or "").strip()


# Deleting an admin removes their business_settings doc
class TestDeleteAdmin:
    def test_delete_admin_removes_settings(self, sa, created):
        name = f"TEST_DelBiz_{SUFFIX}"
        uid, phone = _mk_admin(sa, created, "01", name)
        g = sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
        assert g.status_code == 200 and g.json()["businessName"] == name
        m = _h("mint", phone)
        p = _sess(m["token"]).patch(f"{BASE_URL}/api/business-settings", json={"address": "TEST_ addr", "bankAccountNumber": "123456789"})
        assert p.status_code == 200, p.text
        assert _h("exists", uid)["exists"] is True
        d = sa.delete(f"{BASE_URL}/api/users/{uid}")
        assert d.status_code == 200 and d.json().get("ok") is True
        assert _h("exists", uid)["exists"] is False
        # user gone
        users = sa.get(f"{BASE_URL}/api/users").json()
        assert not any(u.get("id") == uid for u in users)
        # deleted admin's session revoked
        r = _sess(m["token"]).get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 401
        assert _h("exists", uid)["exists"] is False

    def test_superadmin_get_deleted_admin_does_not_recreate(self, sa, created):
        """Edge: super admin GET ?adminId=<deleted uid> must not re-seed an orphan doc."""
        uid, _ = _mk_admin(sa, created, "02", f"TEST_Re_{SUFFIX}")
        sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
        sa.delete(f"{BASE_URL}/api/users/{uid}")
        sa.get(f"{BASE_URL}/api/business-settings", params={"adminId": uid})
        ex = _h("exists", uid)["exists"]
        # clean up any recreated orphan regardless of outcome (by our own id)
        if ex:
            subprocess.call(["python", "-c", (
                "import os;from pymongo import MongoClient;from dotenv import load_dotenv;"
                "load_dotenv('/app/backend/.env');db=MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']];"
                f"db.business_settings.delete_one({{'_id':'{uid}'}})")])
        assert ex is False, "GET /business-settings?adminId=<deleted admin> re-creates an orphan settings doc"


# Deleting a supervisor / driver keeps the admin's settings
class TestDeleteNonAdmin:
    @pytest.mark.parametrize("role,tail", [("supervisor", "11"), ("driver", "12")])
    def test_delete_child_keeps_admin_settings(self, sa, created, role, tail):
        name = f"TEST_Keep_{role}_{SUFFIX}"
        uid, phone = _mk_admin(sa, created, "1" + tail[-1] + "0", name)
        m = _h("mint", phone)
        adm = _sess(m["token"])
        adm.patch(f"{BASE_URL}/api/business-settings", json={"address": "TEST_ keep addr"})
        r = adm.post(f"{BASE_URL}/api/users", json={
            "name": f"TEST_{role}_{SUFFIX}", "phone": f"76{SUFFIX}{tail}", "pin": "5678",
            "role": role, "status": "active",
        })
        assert r.status_code in (200, 201), r.text
        cid = r.json()["id"]
        created.append(cid)
        assert _h("exists", cid)["exists"] is False
        d = adm.delete(f"{BASE_URL}/api/users/{cid}")
        assert d.status_code == 200, d.text
        assert _h("exists", uid)["exists"] is True
        s = adm.get(f"{BASE_URL}/api/business-settings").json()
        assert s["businessName"] == name and s["address"] == "TEST_ keep addr"

    def test_task_admin_settings_intact(self):
        r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
        assert r.status_code == 200, r.text
        tok = r.json().get("token") or r.json().get("sessionToken")
        d = _sess(tok).get(f"{BASE_URL}/api/business-settings").json()
        assert (d.get("businessName") or "").strip()
        print("TASK settings:", {k: bool((d.get(k) or "").strip()) if isinstance(d.get(k), str) or d.get(k) is None else d.get(k)
                                 for k in ("businessName", "address", "gstin", "phone", "logo", "bankAccountNumber", "bankIfsc", "signature", "gstRegistered")})
