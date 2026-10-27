# Iteration 99: PIN uniqueness removed (phone is the only unique key) + remaining security gaps
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"

SA_PHONE, SA_PIN = "9666888937", "1111"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
BALAJI_ID = "mvpgacy8-d5hi7ao"  # another tenant's admin
TRUSTED_DEVICE = "e2e-test-device-1"


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def _phone():
    return "7" + str(uuid.uuid4().int)[:9]


@pytest.fixture(scope="module")
def sa():
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    assert r.status_code == 200, r.text
    assert r.json().get("sessionToken")
    return r.json()


@pytest.fixture(scope="module")
def ravi():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    assert r.status_code == 200, r.text
    assert r.json().get("sessionToken")
    return r.json()


@pytest.fixture(scope="module")
def created(sa):
    ids = []
    yield ids
    for uid in ids:
        requests.delete(f"{API}/users/{uid}", headers=_auth(sa["sessionToken"]), timeout=20)


# --- PIN may repeat across users ---
class TestPinNotUnique:
    def test_anon_register_admin_with_ravi_pin(self, created):
        body = {"name": "TEST_RegAdmin", "phone": _phone(), "pin": RAVI_PIN, "role": "admin",
                "status": "active", "businessName": "TEST_Biz"}
        r = requests.post(f"{API}/users", json=body, timeout=20)
        assert r.status_code == 200, r.text
        u = r.json()
        created.append(u["id"])
        assert "uses this password" not in r.text
        assert u["status"] == "pending"  # forced pending for anonymous
        assert "pin" not in u
        assert u.get("role") == "admin"

    def test_sa_adds_supervisor_and_driver_with_repeated_pin(self, sa, ravi, created):
        for role, pin in (("supervisor", RAVI_PIN), ("driver", SA_PIN)):
            body = {"name": f"TEST_SA_{role}", "phone": _phone(), "pin": pin, "role": role,
                    "createdBy": ravi["id"]}
            r = requests.post(f"{API}/users", json=body, headers=_auth(sa["sessionToken"]), timeout=20)
            assert r.status_code == 200, r.text
            created.append(r.json()["id"])
            assert r.json().get("pin") == pin  # super admin sees pin

    def test_admin_adds_supervisor_repeated_pin_and_both_login(self, ravi, created):
        ph = _phone()
        body = {"name": "TEST_RaviSup", "phone": ph, "pin": RAVI_PIN, "role": "supervisor",
                "createdBy": ravi["id"]}
        r = requests.post(f"{API}/users", json=body, headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200, r.text
        u = r.json()
        created.append(u["id"])
        assert "pin" not in u
        # both accounts share PIN 2288 -> each phone resolves to its own account
        a = _signin(ph, RAVI_PIN)
        b = _signin(RAVI_PHONE, RAVI_PIN)
        assert a.status_code == 200 and b.status_code == 200, (a.text, b.text)
        assert a.json()["id"] == u["id"] and a.json()["role"] == "supervisor"
        assert b.json()["id"] == ravi["id"] and b.json()["role"] == "admin"
        # PATCH PIN to an existing PIN (SA's 1111) -> 200 and login works with it
        p = requests.patch(f"{API}/users/{u['id']}", json={"pin": SA_PIN},
                           headers=_auth(ravi["sessionToken"]), timeout=20)
        assert p.status_code == 200, p.text
        assert "pin" not in p.json()
        assert _signin(ph, SA_PIN).json()["id"] == u["id"]
        TestPinNotUnique.sup = u


# --- phone remains unique ---
class TestDuplicatePhone:
    def test_create_dup_phone(self, ravi):
        body = {"name": "TEST_dup", "phone": RAVI_PHONE, "pin": "4321", "role": "admin"}
        r = requests.post(f"{API}/users", json=body, timeout=20)
        assert r.status_code == 400
        assert r.json()["detail"] == "A user with this phone already exists"

    def test_patch_dup_phone(self, ravi):
        sup = TestPinNotUnique.sup
        r = requests.patch(f"{API}/users/{sup['id']}", json={"phone": RAVI_PHONE},
                           headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 400
        assert r.json()["detail"] == "A user with this phone already exists"


# --- security gates ---
class TestSecurity:
    def test_patch_anon_401(self):
        assert requests.patch(f"{API}/users/s1", json={}, timeout=20).status_code == 401

    def test_patch_spoof_xuserid_401(self):
        r = requests.patch(f"{API}/users/s1", json={"pin": "0000"}, headers={"X-User-Id": "s1"}, timeout=20)
        assert r.status_code == 401

    def test_patch_cross_tenant_403(self, ravi):
        for uid in ("s1", BALAJI_ID):
            r = requests.patch(f"{API}/users/{uid}", json={"name": "x"}, headers=_auth(ravi["sessionToken"]), timeout=20)
            assert r.status_code == 403, (uid, r.text)

    def test_patch_self_hides_pin(self, ravi):
        r = requests.patch(f"{API}/users/{ravi['id']}", json={}, headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200
        assert "pin" not in r.json()

    def test_sa_patch_sees_pin(self, sa):
        r = requests.patch(f"{API}/users/s1", json={}, headers=_auth(sa["sessionToken"]), timeout=20)
        assert r.status_code == 200
        assert r.json().get("pin") == SA_PIN

    def test_create_supervisor_anon_401(self, ravi):
        body = {"name": "TEST_x", "phone": _phone(), "pin": "1234", "role": "supervisor", "createdBy": ravi["id"]}
        assert requests.post(f"{API}/users", json=body, timeout=20).status_code == 401
        body["role"] = "driver"
        assert requests.post(f"{API}/users", json=body, timeout=20).status_code == 401

    def test_supervisor_cannot_create_supervisor(self, ravi):
        tok = _signin(TestPinNotUnique.sup["phone"], SA_PIN).json()["sessionToken"]
        body = {"name": "TEST_y", "phone": _phone(), "pin": "1234", "role": "supervisor", "createdBy": ravi["id"]}
        assert requests.post(f"{API}/users", json=body, headers=_auth(tok), timeout=20).status_code == 403

    def test_cleanup_requires_super(self, ravi):
        assert requests.post(f"{API}/users/cleanup-duplicates", timeout=20).status_code == 403
        assert requests.post(f"{API}/users/cleanup-duplicates", headers=_auth(ravi["sessionToken"]), timeout=20).status_code == 403

    def test_subscription_requires_session(self, ravi):
        r = requests.post(f"{API}/users/{ravi['id']}/subscription", json={"action": "toggle_auto"}, timeout=20)
        assert r.status_code == 403, r.text
        r2 = requests.post(f"{API}/users/{ravi['id']}/subscription", json={"action": "toggle_auto"},
                           headers={"X-User-Id": "s1"}, timeout=20)
        assert r2.status_code == 403, r2.text

    def test_trusted_devices_gated(self, ravi, sa):
        assert requests.get(f"{API}/2fa/trusted-devices/s1", timeout=20).status_code == 401
        assert requests.get(f"{API}/2fa/trusted-devices/s1", headers=_auth(ravi["sessionToken"]), timeout=20).status_code == 401
        assert requests.delete(f"{API}/2fa/trusted-devices/s1/{TRUSTED_DEVICE}", timeout=20).status_code == 401
        r = requests.get(f"{API}/2fa/trusted-devices/s1", headers=_auth(sa["sessionToken"]), timeout=20)
        assert r.status_code == 200

    def test_setup_status_public(self):
        r = requests.get(f"{API}/setup-status", timeout=20)
        assert r.status_code == 200 and r.json() == {"hasUsers": True}

    def test_2fa_lockout_after_5(self):
        dev = f"TEST_dev_{uuid.uuid4().hex[:8]}"
        try:
            s = requests.post(f"{API}/2fa/send", json={"userId": "s1", "deviceId": dev}, timeout=90)
            print("2fa/send status", s.status_code, s.text[:200])
        except requests.exceptions.RequestException as e:
            print("2fa/send error (challenge is stored before email send)", e)
        details = []
        for _ in range(6):
            v = requests.post(f"{API}/2fa/verify", json={"userId": "s1", "deviceId": dev, "code": "000000x"}, timeout=20)
            assert v.status_code == 400
            assert "sessionToken" not in v.text
            details.append(v.json()["detail"])
        assert details[:4] == ["Incorrect verification code"] * 4
        assert "Too many" in details[4]
        assert "No verification pending" in details[5]


# --- probes (report-only findings) ---
class TestProbes:
    def test_admin_cannot_create_active_admin(self, ravi, created):
        body = {"name": "TEST_probe_admin", "phone": _phone(), "pin": "1234", "role": "admin", "status": "active"}
        r = requests.post(f"{API}/users", json=body, headers=_auth(ravi["sessionToken"]), timeout=20)
        if r.status_code == 200:
            created.append(r.json()["id"])
        assert not (r.status_code == 200 and r.json().get("status") == "active"), "admin created an ACTIVE admin"

    def test_admin_cannot_create_into_other_tenant(self, ravi, created):
        body = {"name": "TEST_probe_xt", "phone": _phone(), "pin": "1234", "role": "supervisor", "createdBy": BALAJI_ID}
        r = requests.post(f"{API}/users", json=body, headers=_auth(ravi["sessionToken"]), timeout=20)
        if r.status_code == 200:
            created.append(r.json()["id"])
        assert not (r.status_code == 200 and r.json().get("createdBy") == BALAJI_ID), "admin created user under another tenant"
