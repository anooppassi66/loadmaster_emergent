# Iteration 504: Driver PIN flow — forgot-pin driver message, driver user create/PIN change/login, cleanup
import os
import random
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"

RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
SAND_PHONE, SAND_PIN = "9000000017", "9017"


def _signin(phone, pin):
    return requests.post(f"{API}/signin", json={"phone": phone, "pin": pin}, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def ravi():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    if r.status_code != 200:
        pytest.skip(f"Ravi login failed {r.status_code} {r.text}")
    return r.json()


# Forgot PIN — driver phone without Gmail gets driver-specific guidance
class TestForgotPinDriver:
    def test_driver_lookup_message(self):
        r = requests.post(f"{API}/forgot-pin/lookup", json={"phone": SAND_PHONE}, timeout=20)
        assert r.status_code == 404, r.text
        assert "Ask your owner to set a new PIN for you from the Drivers page." in r.json().get("detail", "")

    def test_unknown_phone(self):
        r = requests.post(f"{API}/forgot-pin/lookup", json={"phone": "9000000599"}, timeout=20)
        assert r.status_code == 404
        assert "No account found" in r.json().get("detail", "")


# Sand driver can sign in with documented PIN and role=driver
class TestSandLogin:
    def test_sand_signin(self):
        r = _signin(SAND_PHONE, SAND_PIN)
        assert r.status_code == 200, r.text
        u = r.json().get("user") or r.json()
        assert (u.get("role") == "driver") or ("driver" in r.text)


# Driver user create → login → PIN change → old PIN fails → cleanup
class TestDriverUserPinLifecycle:
    def test_lifecycle(self, ravi):
        tok = ravi["sessionToken"]
        phone = f"90000005{random.randint(50, 99)}"
        r = requests.post(f"{API}/users", headers=_auth(tok), json={
            "name": "TEST_PinDriverAPI", "phone": phone, "pin": "4827", "role": "driver",
            "createdBy": ravi.get("user", {}).get("id"),
        }, timeout=20)
        if r.status_code == 409 or r.status_code == 400:
            pytest.skip(f"phone collision: {r.text}")
        assert r.status_code in (200, 201), r.text
        uid = r.json()["id"]
        try:
            assert _signin(phone, "4827").status_code == 200
            p = requests.patch(f"{API}/users/{uid}", headers=_auth(tok), json={"pin": "6392"}, timeout=20)
            assert p.status_code == 200, p.text
            assert _signin(phone, "6392").status_code == 200
            assert _signin(phone, "4827").status_code in (400, 401, 403)
        finally:
            d = requests.delete(f"{API}/users/{uid}", headers=_auth(tok), timeout=20)
            assert d.status_code in (200, 204), d.text
        assert _signin(phone, "6392").status_code != 200
