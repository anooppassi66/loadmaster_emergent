# GST lookup endpoint tests (APIserver.in proxy; APISERVER_KEY not configured -> 503)
import os
import pytest
import requests

BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")).rstrip("/")
VALID = "27AAPFU0939F1ZV"
BAD_CHECKSUM = "27AAPFU0939F1ZX"


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code} {r.text[:200]}")
    t = r.json().get("sessionToken")
    if not t:
        pytest.skip("no sessionToken")
    return t


def H(t):
    return {"Authorization": f"Bearer {t}", "Content-Type": "application/json"}


# Auth guard
def test_no_token_401():
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": VALID}, timeout=20)
    assert r.status_code == 401, r.text


def test_bad_token_401():
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": VALID},
                      headers={"Authorization": "Bearer junk"}, timeout=20)
    assert r.status_code == 401, r.text


# Validation
def test_bad_checksum_400(token):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": BAD_CHECKSUM}, headers=H(token), timeout=20)
    assert r.status_code == 400
    assert r.json()["detail"].startswith("Invalid GSTIN")


@pytest.mark.parametrize("g", ["27AAP", "", "27aapfu0939f1zx", "ABCDEFGHIJKLMNO", "27AAPFU0939F1ZV1"])
def test_invalid_inputs_400(token, g):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": g}, headers=H(token), timeout=20)
    assert r.status_code == 400, f"{g}: {r.status_code} {r.text}"
    assert "Invalid GSTIN" in r.json()["detail"]


def test_lowercase_valid_normalized_503(token):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": " 27aapfu0939f1zv "}, headers=H(token), timeout=20)
    assert r.status_code == 503, r.text


def test_missing_body_422(token):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={}, headers=H(token), timeout=20)
    assert r.status_code == 422


# Key not configured
def test_valid_not_setup_503(token):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": VALID}, headers=H(token), timeout=20)
    assert r.status_code == 503, r.text
    assert r.json()["detail"] == "GST lookup is not set up yet. Enter details manually."
    assert "apiserver" not in r.text.lower() or "key" not in r.text.lower()


# Customer save with GSTIN (manual path)
def test_customer_save_with_gstin(token):
    r = requests.post(f"{BASE_URL}/api/customers", headers=H(token), timeout=20,
                      json={"name": "TEST_GST API Cust", "phone": "9876500011", "gstin": VALID, "customerType": "gst"})
    assert r.status_code in (200, 201), r.text
    c = r.json()
    assert c["gstin"] == VALID and c["customerType"] == "gst"
    lst = requests.get(f"{BASE_URL}/api/customers", headers=H(token), timeout=20).json()
    assert any(x["id"] == c["id"] and x["gstin"] == VALID for x in lst)
    d = requests.delete(f"{BASE_URL}/api/customers/{c['id']}", headers=H(token), timeout=20)
    assert d.status_code in (200, 204)
