# Business Settings signature (stamp) field: PATCH/GET/clear — admin Task tenant
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
SIG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    r = sess.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    tok = r.json().get("token") or r.json().get("sessionToken")
    assert tok, r.json()
    sess.headers.update({"Authorization": f"Bearer {tok}"})
    yield sess
    # cleanup: always clear signature
    sess.patch(f"{BASE_URL}/api/business-settings", json={"signature": ""})


def _scope_params(s):
    return {}


class TestSignature:
    def test_get_settings(self, s):
        r = s.get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 200
        assert "_id" not in r.json()

    def test_patch_signature_persists(self, s):
        before = s.get(f"{BASE_URL}/api/business-settings").json()
        r = s.patch(f"{BASE_URL}/api/business-settings", json={"signature": SIG})
        assert r.status_code == 200, r.text
        assert r.json()["signature"] == SIG
        g = s.get(f"{BASE_URL}/api/business-settings").json()
        assert g["signature"] == SIG
        # other fields untouched
        assert g.get("businessName") == before.get("businessName")
        assert g.get("logo") == before.get("logo")

    def test_patch_other_field_keeps_signature(self, s):
        cur = s.get(f"{BASE_URL}/api/business-settings").json()
        r = s.patch(f"{BASE_URL}/api/business-settings", json={"tagline": cur.get("tagline") or ""})
        assert r.status_code == 200
        assert s.get(f"{BASE_URL}/api/business-settings").json()["signature"] == SIG

    def test_clear_signature(self, s):
        r = s.patch(f"{BASE_URL}/api/business-settings", json={"signature": ""})
        assert r.status_code == 200
        g = s.get(f"{BASE_URL}/api/business-settings").json()
        assert g.get("signature") == ""

    def test_unauth_patch_rejected(self):
        r = requests.patch(f"{BASE_URL}/api/business-settings", json={"signature": SIG})
        assert r.status_code in (401, 403)
