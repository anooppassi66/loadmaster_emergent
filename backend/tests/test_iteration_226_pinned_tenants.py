# Iteration 226: Super Admin pinned tenants (PATCH /api/me/pinned-tenants, GET /api/me pinnedTenantIds)
import os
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
TRUSTED_DEVICE = "e2e-test-device-1"


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def sa_tok():
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    assert r.status_code == 200, r.text
    tok = r.json().get("sessionToken")
    assert tok
    yield tok
    # cleanup: unpin everything
    requests.patch(f"{API}/me/pinned-tenants", json={"ids": []}, headers=_auth(tok), timeout=20)


@pytest.fixture(scope="module")
def ravi_tok():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    assert r.status_code == 200, r.text
    tok = r.json().get("sessionToken")
    if not tok:
        pytest.skip("Ravi has no session token")
    return tok


# Pinned tenants: save, read back, dedupe, clear
class TestPinnedTenants:
    def test_set_and_get(self, sa_tok):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": ["mvpgacy8-d5hi7ao", "mvrlsc83-iyunfoj"]},
                           headers=_auth(sa_tok), timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["pinnedTenantIds"] == ["mvpgacy8-d5hi7ao", "mvrlsc83-iyunfoj"]
        me = requests.get(f"{API}/me", headers={**_auth(sa_tok), "X-User-Id": "s1"}, timeout=20)
        assert me.status_code == 200
        assert me.json().get("pinnedTenantIds") == ["mvpgacy8-d5hi7ao", "mvrlsc83-iyunfoj"]
        assert "pin" not in me.json() and "pinHash" not in me.json()

    def test_dedupe_and_empty_strings(self, sa_tok):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": ["a1", "a1", "", "b2"]},
                           headers=_auth(sa_tok), timeout=20)
        assert r.status_code == 200
        assert r.json()["pinnedTenantIds"] == ["a1", "b2"]

    def test_invalid_body(self, sa_tok):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": "notalist"}, headers=_auth(sa_tok), timeout=20)
        assert r.status_code == 422

    def test_clear(self, sa_tok):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": []}, headers=_auth(sa_tok), timeout=20)
        assert r.status_code == 200 and r.json()["pinnedTenantIds"] == []
        me = requests.get(f"{API}/me", headers={**_auth(sa_tok), "X-User-Id": "s1"}, timeout=20)
        assert me.json().get("pinnedTenantIds") == []

    def test_admin_forbidden(self, ravi_tok):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": ["x"]}, headers=_auth(ravi_tok), timeout=20)
        assert r.status_code == 403, r.text

    def test_no_session(self):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": ["x"]}, timeout=20)
        assert r.status_code == 401, f"expected 401 got {r.status_code}: {r.text}"

    def test_x_user_id_ignored(self):
        r = requests.patch(f"{API}/me/pinned-tenants", json={"ids": ["x"]}, headers={"X-User-Id": "s1"}, timeout=20)
        assert r.status_code in (401, 403), r.text

    def test_me_bearer_only(self, sa_tok):
        # GET /me identifies by X-User-Id only; Bearer alone -> 401 (informational)
        r = requests.get(f"{API}/me", headers=_auth(sa_tok), timeout=20)
        print("GET /me bearer-only status:", r.status_code)
