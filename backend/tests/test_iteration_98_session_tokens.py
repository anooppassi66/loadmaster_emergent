# Iteration 98: server-issued session tokens securing GET/DELETE users, sync users scoping, /me redaction, 2FA token gating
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
GIRI_PHONE, GIRI_PIN = "9666622222", "2222"
SATHI_PHONE, SATHI_PIN = "9000000023", "9023"
TRUSTED_DEVICE = "e2e-test-device-1"


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def sa():
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d.get("sessionToken"), "super admin on trusted device must get token"
    return d


@pytest.fixture(scope="module")
def ravi():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d.get("sessionToken")
    return d


@pytest.fixture(scope="module")
def created():
    ids = []
    yield ids
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    tok = r.json().get("sessionToken")
    for uid in ids:
        requests.delete(f"{API}/users/{uid}", headers=_auth(tok), timeout=20)


def _create_user(creator, role, created_list, name_prefix="TEST_"):
    phone = "7" + str(uuid.uuid4().int)[:9]
    pin = str(uuid.uuid4().int)[:4]
    body = {"name": f"{name_prefix}{role}_{phone[-4:]}", "phone": phone, "pin": pin, "role": role,
            "createdBy": creator["id"]}
    r = requests.post(f"{API}/users", json=body, headers={"X-User-Id": creator["id"]}, timeout=20)
    assert r.status_code in (200, 201), r.text
    u = r.json()
    created_list.append(u["id"])
    return u, pin


class TestUsersList:
    def test_anonymous_401(self):
        assert requests.get(f"{API}/users", timeout=20).status_code == 401

    def test_x_user_id_only_401(self):
        assert requests.get(f"{API}/users", headers={"X-User-Id": "s1"}, timeout=20).status_code == 401

    def test_random_token_401(self):
        assert requests.get(f"{API}/users", headers=_auth("x" * 43), timeout=20).status_code == 401
        assert requests.get(f"{API}/users", headers=_auth("short"), timeout=20).status_code == 401

    def test_super_admin_sees_all_with_pin(self, sa):
        r = requests.get(f"{API}/users", headers=_auth(sa["sessionToken"]), timeout=20)
        assert r.status_code == 200
        rows = r.json()
        roles = {u.get("role") for u in rows}
        assert "super_admin" in roles and "admin" in roles
        me = [u for u in rows if u["id"] == sa["id"]][0]
        assert me.get("pin") == SA_PIN
        assert all("_id" not in u and "securityAnswerHash" not in u for u in rows)

    def test_admin_scoped_no_pin(self, ravi):
        r = requests.get(f"{API}/users", headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200
        rows = r.json()
        assert any(u["id"] == ravi["id"] for u in rows)
        for u in rows:
            assert "pin" not in u
            assert u["id"] == ravi["id"] or u.get("createdBy") == ravi["id"], u.get("name")
            assert u.get("role") != "super_admin"


class TestOtherRoles:
    def test_supervisor_scoped(self):
        r = _signin(GIRI_PHONE, GIRI_PIN)
        if r.status_code != 200:
            pytest.skip(f"Giri signin failed {r.status_code}: {r.text}")
        d = r.json()
        assert d.get("sessionToken") and "pin" not in d
        rows = requests.get(f"{API}/users", headers=_auth(d["sessionToken"]), timeout=20).json()
        tenant = d.get("createdBy")
        for u in rows:
            assert "pin" not in u
            if u["id"] != d["id"]:
                assert "pinHash" not in u
                assert u["id"] == tenant or u.get("createdBy") == tenant

    def test_driver_signin_token(self):
        r = _signin(SATHI_PHONE, SATHI_PIN)
        if r.status_code != 200:
            pytest.skip(f"Sathi signin failed {r.status_code}: {r.text}")
        d = r.json()
        assert d.get("sessionToken")
        rows = requests.get(f"{API}/users", headers=_auth(d["sessionToken"]), timeout=20).json()
        assert all("pin" not in u for u in rows)
        assert all(("pinHash" not in u) or u["id"] == d["id"] for u in rows)


class TestCreatedRoleScoping:
    """Giri/Sathi creds are stale/disabled -> verify with fresh TEST_ supervisor/driver under Ravi."""

    @pytest.mark.parametrize("role", ["supervisor", "driver"])
    def test_role_scoping(self, ravi, created, role):
        u, pin = _create_user(ravi, role, created)
        s = _signin(u["phone"], pin)
        assert s.status_code == 200, s.text
        d = s.json()
        assert d.get("sessionToken") and "pin" not in d
        rows = requests.get(f"{API}/users", headers=_auth(d["sessionToken"]), timeout=20).json()
        ids = {x["id"] for x in rows}
        assert d["id"] in ids and ravi["id"] in ids
        for x in rows:
            assert "pin" not in x and x.get("role") != "super_admin"
            if x["id"] != d["id"]:
                assert "pinHash" not in x
            assert x["id"] == ravi["id"] or x.get("createdBy") == ravi["id"] or x["id"] == d["id"]


class TestSync:
    def test_sync_anonymous_users_empty(self):
        r = requests.get(f"{API}/sync", timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert d["users"] == []
        assert "customers" in d and "payments" in d

    def test_sync_with_x_user_id_only_empty(self):
        d = requests.get(f"{API}/sync", headers={"X-User-Id": "s1"}, timeout=30).json()
        assert d["users"] == []

    def test_sync_admin_scoped(self, ravi):
        d = requests.get(f"{API}/sync", headers=_auth(ravi["sessionToken"]), timeout=30).json()
        assert len(d["users"]) >= 1
        assert all("pin" not in u for u in d["users"])
        assert all(u["id"] == ravi["id"] or u.get("createdBy") == ravi["id"] for u in d["users"])

    def test_sync_sa_all(self, sa):
        d = requests.get(f"{API}/sync", headers=_auth(sa["sessionToken"]), timeout=30).json()
        assert any(u.get("role") == "super_admin" for u in d["users"])


class TestDelete:
    def test_delete_anonymous_401(self):
        assert requests.delete(f"{API}/users/does-not-matter", timeout=20).status_code == 401
        assert requests.delete(f"{API}/users/s1", headers={"X-User-Id": "s1"}, timeout=20).status_code == 401

    def test_sa_cannot_delete_sa(self, sa):
        r = requests.delete(f"{API}/users/s1", headers=_auth(sa["sessionToken"]), timeout=20)
        assert r.status_code == 403

    def test_admin_cannot_delete_other_admins_user(self, ravi, sa, created):
        # find a user created by another admin
        rows = requests.get(f"{API}/users", headers=_auth(sa["sessionToken"]), timeout=20).json()
        others = [u for u in rows if u.get("createdBy") and u.get("createdBy") != ravi["id"]
                  and u.get("role") in ("supervisor", "driver")]
        if not others:
            pytest.skip("no user from another admin")
        r = requests.delete(f"{API}/users/{others[0]['id']}", headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 403
        # still exists
        rows2 = requests.get(f"{API}/users", headers=_auth(sa["sessionToken"]), timeout=20).json()
        assert any(u["id"] == others[0]["id"] for u in rows2)

    def test_admin_cannot_delete_other_admin(self, ravi, sa):
        rows = requests.get(f"{API}/users", headers=_auth(sa["sessionToken"]), timeout=20).json()
        others = [u for u in rows if u.get("role") == "admin" and u["id"] != ravi["id"]]
        if not others:
            pytest.skip("no other admin")
        r = requests.delete(f"{API}/users/{others[0]['id']}", headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 403

    def test_admin_deletes_own_supervisor(self, ravi, created):
        u, pin = _create_user(ravi, "supervisor", created)
        # supervisor signs in -> token; deleting should revoke its sessions
        s = _signin(u["phone"], pin)
        stok = s.json().get("sessionToken") if s.status_code == 200 else None
        r = requests.delete(f"{API}/users/{u['id']}", headers=_auth(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200 and r.json().get("ok") is True
        rows = requests.get(f"{API}/users", headers=_auth(ravi["sessionToken"]), timeout=20).json()
        assert not any(x["id"] == u["id"] for x in rows)
        if stok:
            assert requests.get(f"{API}/users", headers=_auth(stok), timeout=20).status_code == 401

    def test_supervisor_cannot_delete(self, ravi, created):
        u, pin = _create_user(ravi, "supervisor", created)
        v, _ = _create_user(ravi, "driver", created)
        s = _signin(u["phone"], pin)
        assert s.status_code == 200, s.text
        r = requests.delete(f"{API}/users/{v['id']}", headers=_auth(s.json()["sessionToken"]), timeout=20)
        assert r.status_code == 403


class TestMeAnd2FA:
    def test_me_no_pin(self):
        r = requests.get(f"{API}/me", headers={"X-User-Id": "s1"}, timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert "pin" not in d and "pinHash" not in d

    def test_sa_untrusted_device_no_token(self):
        r = _signin(SA_PHONE, SA_PIN, f"untrusted-{uuid.uuid4()}")
        assert r.status_code == 200
        assert "sessionToken" not in r.json()

    def test_sa_no_device_no_token(self):
        r = _signin(SA_PHONE, SA_PIN)
        assert r.status_code == 200
        assert "sessionToken" not in r.json()

    def test_2fa_verify_without_pending_400(self):
        r = requests.post(f"{API}/2fa/verify", json={"userId": "s1", "deviceId": "x-none", "code": "000000"}, timeout=20)
        assert r.status_code == 400
        assert "sessionToken" not in r.json()


class TestSecurityGaps:
    """Probes for remaining PIN leak / auth gaps outside the two fixed endpoints."""

    def test_patch_user_anonymous_does_not_leak_pin(self):
        r = requests.patch(f"{API}/users/s1", json={}, timeout=20)
        body = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        assert not (r.status_code == 200 and "pin" in body), f"PATCH /users/s1 anonymous leaks pin: {body.get('pin')}"

    def test_trusted_devices_requires_auth(self):
        r = requests.get(f"{API}/2fa/trusted-devices/s1", timeout=20)
        assert r.status_code in (401, 403), f"trusted-devices exposed anonymously: {r.status_code}"
