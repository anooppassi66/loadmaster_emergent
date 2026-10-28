# Iteration 108: Business Settings pdfBrandMode (PDF Display Settings: logo | name | both)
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

RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
TRUSTED_DEVICE = "e2e-test-device-1"


@pytest.fixture(scope="module")
def ravi_id():
    r = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN, "deviceId": TRUSTED_DEVICE}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()["id"]


@pytest.fixture(scope="module", autouse=True)
def restore(ravi_id):
    yield
    # Always restore Ravindar to default 'name'
    requests.patch(f"{API}/business-settings", params={"adminId": ravi_id}, json={"pdfBrandMode": "name"}, timeout=20)


def _get(aid):
    r = requests.get(f"{API}/business-settings", params={"adminId": aid}, timeout=20)
    assert r.status_code == 200
    return r.json()


# Default / existing doc
def test_get_settings_no_mongo_id(ravi_id):
    d = _get(ravi_id)
    assert "_id" not in d
    assert d.get("pdfBrandMode") in (None, "name", "logo", "both")


# Each mode persists (PATCH → GET)
@pytest.mark.parametrize("mode", ["both", "logo", "name"])
def test_patch_mode_persists(ravi_id, mode):
    r = requests.patch(f"{API}/business-settings", params={"adminId": ravi_id}, json={"pdfBrandMode": mode}, timeout=20)
    assert r.status_code == 200
    assert r.json()["pdfBrandMode"] == mode
    assert _get(ravi_id)["pdfBrandMode"] == mode


# Patching mode must not wipe other fields (logo / businessName)
def test_patch_mode_preserves_other_fields(ravi_id):
    before = _get(ravi_id)
    requests.patch(f"{API}/business-settings", params={"adminId": ravi_id}, json={"pdfBrandMode": "both"}, timeout=20)
    after = _get(ravi_id)
    assert after["businessName"] == before["businessName"]
    assert after.get("logo") == before.get("logo")
    assert after.get("invoiceCounter") == before.get("invoiceCounter")


# Invalid value should be rejected (validation)
def test_patch_invalid_mode_rejected(ravi_id):
    r = requests.patch(f"{API}/business-settings", params={"adminId": ravi_id}, json={"pdfBrandMode": "TEST_bogus"}, timeout=20)
    ok = r.status_code in (400, 422)
    # restore immediately if accepted
    if not ok:
        requests.patch(f"{API}/business-settings", params={"adminId": ravi_id}, json={"pdfBrandMode": "name"}, timeout=20)
    assert ok, f"invalid pdfBrandMode accepted with {r.status_code}"
