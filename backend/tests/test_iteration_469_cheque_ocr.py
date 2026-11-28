# Cheque OCR (POST /api/ocr/cheque) — AI vision + IFSC verification
import base64
import os
import pytest
import requests

def _base_url():
    v = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not v:
        for line in open("/app/frontend/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                v = line.split("=", 1)[1].strip().strip('"')
    return v.rstrip("/")

BASE_URL = _base_url()
IMG = "/app/test_cheque.jpg"


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288"}, timeout=20)
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    return r.json()["sessionToken"]


@pytest.fixture(scope="module")
def data_uri():
    with open(IMG, "rb") as fh:
        return "data:image/jpeg;base64," + base64.b64encode(fh.read()).decode()


@pytest.fixture(scope="module")
def scan(token, data_uri):
    r = requests.post(f"{BASE_URL}/api/ocr/cheque", json={"image": data_uri}, headers={"Authorization": f"Bearer {token}"}, timeout=90)
    print("SCAN:", r.status_code, r.text)
    assert r.status_code == 200, r.text
    return r.json()


class TestChequeOcr:
    def test_unauthenticated_401(self, data_uri):
        r = requests.post(f"{BASE_URL}/api/ocr/cheque", json={"image": data_uri}, timeout=30)
        assert r.status_code == 401

    def test_empty_image_400(self, token):
        r = requests.post(f"{BASE_URL}/api/ocr/cheque", json={"image": ""}, headers={"Authorization": f"Bearer {token}"}, timeout=30)
        assert r.status_code == 400

    def test_bad_scheme_400(self, token):
        r = requests.post(f"{BASE_URL}/api/ocr/cheque", json={"image": "hello"}, headers={"Authorization": f"Bearer {token}"}, timeout=30)
        assert r.status_code == 400

    def test_response_shape(self, scan):
        for k in ("bankName", "branch", "ifsc", "accountNumber", "holderName", "accountType", "chequeNumber", "micr", "ifscVerified"):
            assert k in scan
        assert isinstance(scan["ifscVerified"], bool)

    def test_account_number(self, scan):
        assert scan["accountNumber"] == "30129876543"

    def test_ifsc_verified(self, scan):
        assert scan["ifsc"] == "SBIN0020063"
        assert scan["ifscVerified"] is True
        assert "State Bank" in scan["bankName"]
        assert scan["branch"]

    def test_account_type_current(self, scan):
        assert scan["accountType"] == "Current"

    def test_holder_and_micr(self, scan):
        assert "SAI" in scan["holderName"].upper()
        assert scan["chequeNumber"] == "123456"
        assert scan["micr"] == "500002011"
