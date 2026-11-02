# Iteration 236: device refresh token (offline sign-in → silent session restore)
import os
import random
import uuid
import pytest
import requests
from pymongo import MongoClient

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


def _env(k):
    with open("/app/backend/.env") as f:
        for line in f:
            if line.startswith(k + "="):
                return line.split("=", 1)[1].strip().strip('"')


mdb = MongoClient(_env("MONGO_URL"))[_env("DB_NAME")]


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _restore(tok, dev):
    return requests.post(f"{API}/session/restore", json={"deviceRefreshToken": tok, "deviceId": dev}, timeout=20)


def _auth(t):
    return {"Authorization": f"Bearer {t}"}


def _phone():
    return "7" + "".join(random.choice("0123456789") for _ in range(9))


@pytest.fixture(scope="module")
def ravi_dev():
    dev = f"TEST_dev_{uuid.uuid4().hex[:8]}"
    r = _signin(RAVI_PHONE, RAVI_PIN, dev)
    assert r.status_code == 200, r.text
    d = r.json()
    yield dev, d
    mdb.device_refresh.delete_many({"deviceId": dev})


# --- signin issues refresh token ---
class TestSigninIssues:
    def test_signin_returns_refresh(self, ravi_dev):
        dev, d = ravi_dev
        assert d.get("sessionToken")
        rt = d.get("deviceRefreshToken")
        assert isinstance(rt, str) and len(rt) >= 32
        assert "pin" not in d  # pinHash is intentionally returned for offline login cache
        row = mdb.device_refresh.find_one({"deviceId": dev})
        assert row and row["uid"] == d["id"] and row["refreshHash"] != rt

    def test_signin_without_device_no_refresh(self):
        r = _signin(RAVI_PHONE, RAVI_PIN)
        assert r.status_code == 200 and "deviceRefreshToken" not in r.json()

    def test_sa_trusted_device_gets_refresh(self):
        r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("sessionToken") and len(d.get("deviceRefreshToken") or "") >= 32

    def test_sa_untrusted_device_no_tokens(self):
        dev = f"TEST_untrusted_{uuid.uuid4().hex[:6]}"
        r = _signin(SA_PHONE, SA_PIN, dev)
        assert r.status_code == 200
        d = r.json()
        assert "sessionToken" not in d and "deviceRefreshToken" not in d
        assert mdb.device_refresh.find_one({"deviceId": dev}) is None


# --- restore flow ---
class TestRestore:
    def test_restore_rotate_and_replay(self, ravi_dev):
        dev, d = ravi_dev
        old = d["deviceRefreshToken"]
        r = _restore(old, dev)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["userId"] == d["id"]
        assert len(j["sessionToken"]) >= 32 and len(j["deviceRefreshToken"]) >= 32
        assert j["deviceRefreshToken"] != old
        me = requests.get(f"{API}/me", headers=_auth(j["sessionToken"]), timeout=20)
        assert me.status_code == 200 and me.json().get("id") == d["id"]
        # replay old → 401
        assert _restore(old, dev).status_code == 401
        # new one still valid (replay didn't burn it)
        r2 = _restore(j["deviceRefreshToken"], dev)
        assert r2.status_code == 200
        d["deviceRefreshToken"] = r2.json()["deviceRefreshToken"]

    def test_wrong_device_401(self, ravi_dev):
        dev, d = ravi_dev
        assert _restore(d["deviceRefreshToken"], dev + "x").status_code == 401
        # still usable on correct device
        r = _restore(d["deviceRefreshToken"], dev)
        assert r.status_code == 200
        d["deviceRefreshToken"] = r.json()["deviceRefreshToken"]

    @pytest.mark.parametrize("tok", ["short", "", "x" * 40, "garbage-" * 6])
    def test_garbage_401(self, tok, ravi_dev):
        assert _restore(tok, ravi_dev[0]).status_code == 401

    def test_missing_device_id(self, ravi_dev):
        r = _restore(ravi_dev[1]["deviceRefreshToken"], "")
        assert r.status_code == 401
        r = requests.post(f"{API}/session/restore", json={"deviceRefreshToken": "a" * 40}, timeout=20)
        assert r.status_code in (401, 422)

    def test_resignin_rotates_old_refresh(self, ravi_dev):
        dev, d = ravi_dev
        prev = d["deviceRefreshToken"]
        r = _signin(RAVI_PHONE, RAVI_PIN, dev)
        new = r.json()["deviceRefreshToken"]
        assert _restore(prev, dev).status_code == 401
        assert mdb.device_refresh.count_documents({"deviceId": dev}) == 1
        rr = _restore(new, dev)
        assert rr.status_code == 200
        d["deviceRefreshToken"] = rr.json()["deviceRefreshToken"]


# --- disabled / deleted users ---
class TestDisabledDeleted:
    @pytest.fixture(scope="class")
    def ravi_tok(self):
        return _signin(RAVI_PHONE, RAVI_PIN).json()["sessionToken"]

    def _make_sup(self, tok):
        ph, pin = _phone(), "4826"
        r = requests.post(f"{API}/users", json={"name": "TEST_restore_sup", "phone": ph, "pin": pin, "role": "supervisor"},
                          headers=_auth(tok), timeout=20)
        assert r.status_code == 200, r.text
        return r.json()["id"], ph, pin

    def test_disabled_user_401_and_row_deleted(self, ravi_tok):
        uid, ph, pin = self._make_sup(ravi_tok)
        dev = f"TEST_dis_{uuid.uuid4().hex[:6]}"
        try:
            s = _signin(ph, pin, dev)
            assert s.status_code == 200, s.text
            rt = s.json()["deviceRefreshToken"]
            p = requests.patch(f"{API}/users/{uid}", json={"disabled": True}, headers=_auth(ravi_tok), timeout=20)
            assert p.status_code == 200, p.text
            assert _restore(rt, dev).status_code == 401
            assert mdb.device_refresh.find_one({"uid": uid}) is None
        finally:
            requests.delete(f"{API}/users/{uid}", headers=_auth(ravi_tok), timeout=20)
            mdb.device_refresh.delete_many({"deviceId": dev})

    def test_delete_user_removes_rows(self, ravi_tok):
        uid, ph, pin = self._make_sup(ravi_tok)
        devs = [f"TEST_del_{uuid.uuid4().hex[:6]}" for _ in range(2)]
        tokens = []
        for dv in devs:
            s = _signin(ph, pin, dv)
            assert s.status_code == 200
            tokens.append(s.json()["deviceRefreshToken"])
        assert mdb.device_refresh.count_documents({"uid": uid}) == 2
        d = requests.delete(f"{API}/users/{uid}", headers=_auth(ravi_tok), timeout=20)
        assert d.status_code == 200
        assert mdb.device_refresh.count_documents({"uid": uid}) == 0
        assert _restore(tokens[0], devs[0]).status_code == 401
