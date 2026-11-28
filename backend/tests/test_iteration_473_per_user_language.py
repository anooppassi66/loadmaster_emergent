# Per-user language (PATCH /api/me/language) — iteration 473
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
ADMIN = {"phone": "6363636363", "pin": "2288"}
RAVI = {"phone": "9666505054", "pin": "2288"}
DRIVER = {"phone": "9000000017", "pin": "9017"}


def _signin(creds):
    r = requests.post(f"{BASE_URL}/api/signin", json={**creds, "deviceId": "e2e-test-device-1"}, timeout=20)
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"signin failed {creds['phone']}: {r.status_code} {r.text[:200]}")
    return r.json()


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def admin():
    return _signin(ADMIN)


@pytest.fixture(scope="module")
def driver():
    return _signin(DRIVER)


@pytest.fixture(scope="module")
def supervisor():
    ravi = _signin(RAVI)
    phone = "8" + str(uuid.uuid4().int)[:9]
    r = requests.post(
        f"{BASE_URL}/api/users",
        json={"name": "TEST_LangSup", "phone": phone, "pin": "4455", "role": "supervisor", "createdBy": ravi["id"]},
        headers=_h(ravi["sessionToken"]),
        timeout=20,
    )
    assert r.status_code in (200, 201), r.text
    uid = r.json()["id"]
    sup = _signin({"phone": phone, "pin": "4455"})
    yield sup
    requests.delete(f"{BASE_URL}/api/users/{uid}", headers=_h(ravi["sessionToken"]), timeout=20)


class TestLanguageEndpoint:
    def test_no_session_401(self):
        r = requests.patch(f"{BASE_URL}/api/me/language", json={"language": "te"}, timeout=20)
        assert r.status_code == 401

    def test_invalid_language_400(self, admin):
        r = requests.patch(f"{BASE_URL}/api/me/language", json={"language": "hi"}, headers=_h(admin["sessionToken"]), timeout=20)
        assert r.status_code == 400

    def test_set_te_and_get_me(self, admin):
        r = requests.patch(f"{BASE_URL}/api/me/language", json={"language": "te"}, headers=_h(admin["sessionToken"]), timeout=20)
        assert r.status_code == 200 and r.json() == {"language": "te"}
        me = requests.get(f"{BASE_URL}/api/me", headers=_h(admin["sessionToken"]), timeout=20)
        assert me.status_code == 200 and me.json().get("language") == "te"

    def test_signin_returns_language(self):
        out = _signin(ADMIN)
        assert out.get("language") == "te"

    def test_isolation_driver_and_supervisor(self, admin, driver, supervisor):
        d = requests.get(f"{BASE_URL}/api/me", headers=_h(driver["sessionToken"]), timeout=20).json()
        s = requests.get(f"{BASE_URL}/api/me", headers=_h(supervisor["sessionToken"]), timeout=20).json()
        assert d.get("language") in (None, "en")
        assert s.get("language") in (None, "en")
        # supervisor picks te, driver picks en, admin unaffected
        assert requests.patch(f"{BASE_URL}/api/me/language", json={"language": "te"}, headers=_h(supervisor["sessionToken"]), timeout=20).status_code == 200
        assert requests.patch(f"{BASE_URL}/api/me/language", json={"language": "en"}, headers=_h(driver["sessionToken"]), timeout=20).status_code == 200
        a = requests.get(f"{BASE_URL}/api/me", headers=_h(admin["sessionToken"]), timeout=20).json()
        assert a.get("language") == "te"
        d = requests.get(f"{BASE_URL}/api/me", headers=_h(driver["sessionToken"]), timeout=20).json()
        assert d.get("language") == "en"

    def test_x_user_id_only_rejected(self, admin):
        r = requests.patch(f"{BASE_URL}/api/me/language", json={"language": "te"}, headers={"X-User-Id": admin["id"]}, timeout=20)
        assert r.status_code == 401

    def test_reset_admin_en(self, admin):
        r = requests.patch(f"{BASE_URL}/api/me/language", json={"language": "en"}, headers=_h(admin["sessionToken"]), timeout=20)
        assert r.status_code == 200
        me = requests.get(f"{BASE_URL}/api/me", headers=_h(admin["sessionToken"]), timeout=20).json()
        assert me.get("language") == "en"
