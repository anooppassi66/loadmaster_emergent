# Iteration 237: /api/session/restore userId guard (403 without rotation on account mismatch)
import os
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE_URL = ""
with open("/app/frontend/.env") as f:
    for line in f:
        if line.startswith("EXPO_BACKEND_URL=") or line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
            break
BASE_URL = os.environ.get("EXPO_BACKEND_URL", BASE_URL).rstrip("/")
API = f"{BASE_URL}/api"

RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
SAND_PHONE, SAND_PIN = "9000000017", "9017"


def _env(k):
    with open("/app/backend/.env") as f:
        for line in f:
            if line.startswith(k + "="):
                return line.split("=", 1)[1].strip().strip('"')


mdb = MongoClient(_env("MONGO_URL"))[_env("DB_NAME")]


def _signin(phone, pin, device):
    return requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": device}, timeout=20)


def _restore(tok, dev, uid=None):
    body = {"deviceRefreshToken": tok, "deviceId": dev}
    if uid is not None:
        body["userId"] = uid
    return requests.post(f"{API}/session/restore", json=body, timeout=20)


@pytest.fixture(scope="module")
def shared_dev():
    dev = f"TEST_dev_{uuid.uuid4().hex[:8]}"
    r = _signin(RAVI_PHONE, RAVI_PIN, dev)
    assert r.status_code == 200, r.text
    ravi = r.json()
    s = _signin(SAND_PHONE, SAND_PIN, dev)
    assert s.status_code == 200, s.text
    sand = s.json()
    yield dev, ravi, sand
    mdb.device_refresh.delete_many({"deviceId": dev})


class TestRestoreUserId:
    # Both accounts on the same device keep their own refresh rows
    def test_two_rows_on_shared_device(self, shared_dev):
        dev, ravi, sand = shared_dev
        assert ravi.get("deviceRefreshToken") and sand.get("deviceRefreshToken")
        rows = list(mdb.device_refresh.find({"deviceId": dev}))
        assert {r["uid"] for r in rows} == {ravi["id"], sand["id"]}

    # Mismatched userId → 403, row hash unchanged, then correct userId → 200
    def test_mismatch_403_no_rotation(self, shared_dev):
        dev, ravi, sand = shared_dev
        tok = ravi["deviceRefreshToken"]
        before = mdb.device_refresh.find_one({"deviceId": dev, "uid": ravi["id"]})["refreshHash"]
        r = _restore(tok, dev, sand["id"])
        assert r.status_code == 403, r.text
        after = mdb.device_refresh.find_one({"deviceId": dev, "uid": ravi["id"]})["refreshHash"]
        assert before == after
        # random/non-existent uid also 403
        r2 = _restore(tok, dev, "nonexistent-uid-xyz")
        assert r2.status_code == 403
        ok = _restore(tok, dev, ravi["id"])
        assert ok.status_code == 200, ok.text
        d = ok.json()
        assert d["userId"] == ravi["id"] and d["sessionToken"] and d["deviceRefreshToken"] != tok
        me = requests.get(f"{API}/me", headers={"Authorization": f"Bearer {d['sessionToken']}"}, timeout=20)
        assert me.status_code == 200 and me.json().get("id") == ravi["id"]
        ravi["deviceRefreshToken"] = d["deviceRefreshToken"]
        # old token replay with correct uid → 401
        assert _restore(tok, dev, ravi["id"]).status_code == 401

    # Sand's token still works for Sand after Ravi's activity
    def test_other_user_token_intact(self, shared_dev):
        dev, ravi, sand = shared_dev
        r = _restore(sand["deviceRefreshToken"], dev, sand["id"])
        assert r.status_code == 200, r.text
        assert r.json()["userId"] == sand["id"]

    # Unknown token with userId → 401 (not 403)
    def test_unknown_token_with_uid_401(self, shared_dev):
        dev, ravi, _ = shared_dev
        r = _restore("x" * 43, dev, ravi["id"])
        assert r.status_code == 401

    # Backward compat: no userId still works
    def test_no_userid_still_works(self, shared_dev):
        dev, ravi, _ = shared_dev
        r = _restore(ravi["deviceRefreshToken"], dev)
        assert r.status_code == 200, r.text
        assert r.json()["userId"] == ravi["id"]
