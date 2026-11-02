# Iteration 229 — Business settings ewbIntraThreshold (E-Way Bill intra-state limit) persistence + validation
import os
import pytest
import requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


@pytest.fixture(scope="module")
def s():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip("Ravi login failed")
    ses = requests.Session()
    ses.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
    yield ses
    ses.patch(f"{BASE}/api/business-settings", json={"ewbIntraThreshold": 50000})


def test_patch_and_get_threshold(s):
    r = s.patch(f"{BASE}/api/business-settings", json={"ewbIntraThreshold": 200000})
    assert r.status_code == 200
    assert r.json()["ewbIntraThreshold"] == 200000
    g = s.get(f"{BASE}/api/business-settings").json()
    assert g["ewbIntraThreshold"] == 200000


@pytest.mark.parametrize("bad", [0, -5, 20_000_000, "abc"])
def test_invalid_threshold_rejected(s, bad):
    r = s.patch(f"{BASE}/api/business-settings", json={"ewbIntraThreshold": bad})
    assert r.status_code == 422
    assert s.get(f"{BASE}/api/business-settings").json()["ewbIntraThreshold"] == 200000


def test_other_patch_keeps_threshold(s):
    cur = s.get(f"{BASE}/api/business-settings").json().get("tagline")
    r = s.patch(f"{BASE}/api/business-settings", json={"tagline": cur})
    assert r.status_code == 200
    assert r.json()["ewbIntraThreshold"] == 200000


def test_restore_default(s):
    r = s.patch(f"{BASE}/api/business-settings", json={"ewbIntraThreshold": 50000})
    assert r.status_code == 200 and r.json()["ewbIntraThreshold"] == 50000
