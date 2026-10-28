# Iteration 107: customer creditDays/advancePayment persistence, edit clearing to Non-GST, OTP email branding
import os
import re
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")


@pytest.fixture(scope="module")
def h():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    j = r.json()
    return {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def created(h):
    ids = []
    yield ids
    for i in ids:
        requests.delete(f"{BASE_URL}/api/customers/{i}", headers=h)


def _get(h, cid):
    lst = requests.get(f"{BASE_URL}/api/customers", headers=h).json()
    lst = lst if isinstance(lst, list) else lst.get("items", [])
    return next((c for c in lst if c["id"] == cid), None)


# Customer create keeps creditDays + advancePayment (iteration_106 bug)
class TestCustomerCreditAdvance:
    def test_create_with_credit_and_advance(self, h, created):
        cid = "test-" + uuid.uuid4().hex[:10]
        body = {"id": cid, "name": "TEST_Cust107", "phone": "9000011107", "address": "Hyd",
                "gstin": "27AAPFU0939F1ZV", "customerType": "gst", "openingBalance": 1000,
                "advancePayment": 500, "creditDays": 30, "createdAt": "2026-01-01T00:00:00Z"}
        r = requests.post(f"{BASE_URL}/api/customers", headers=h, json=body)
        assert r.status_code in (200, 201), r.text
        created.append(r.json().get("id", cid))
        c = _get(h, created[-1])
        assert c is not None
        assert c.get("creditDays") == 30
        assert c.get("advancePayment") == 500
        assert c.get("gstin") == "27AAPFU0939F1ZV"
        assert "_id" not in c

    def test_edit_switch_non_gst_clears(self, h, created):
        if not created:
            pytest.skip("no customer")
        cid = created[-1]
        r = requests.patch(f"{BASE_URL}/api/customers/{cid}", headers=h,
                           json={"name": "TEST_Cust107", "gstin": "", "customerType": "non_gst",
                                 "openingBalance": 0, "advancePayment": 0, "creditDays": None})
        assert r.status_code == 200, r.text
        c = _get(h, cid)
        assert c.get("gstin") == ""
        assert c.get("customerType") == "non_gst"
        assert c.get("openingBalance") == 0
        assert c.get("advancePayment") == 0


# OTP email template uses Load Master branding (code review, no real email sent)
class TestOtpEmailBranding:
    def test_brand_in_source(self):
        src = open("/app/backend/server.py").read()
        assert re.search(r'^BRAND_NAME\s*=\s*"Load Master"', src, re.M)
        fn = src[src.index("async def _send_otp_email"):]
        fn = fn[: fn.index("\nasync def ", 10) if "\nasync def " in fn[10:] else len(fn)]
        assert 'subject = f"{from_name} – Verify your email address"' in fn
        assert "from_name = BRAND_NAME" in fn
        assert "GSM Suppliers" not in fn
