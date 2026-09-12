"""
Backend regression tests for iteration 25.

Focus areas (from review request):
1. REGRESSION: GET /api/users returns non-null businessName on every
   admin/super_admin row (backfill worked). Sandeep (9666888937) and
   Ravi/Ravindar (9666505054) each have `businessName` present.
2. REGRESSION: POST /api/trips with invalid body returns 422 (not 500)
   with `detail` from pydantic ValidationError.
3. Signin still works for Sandeep super_admin and Ravi admin;
   wrong PIN / empty PIN returns 401.
4. OTP register: /auth/register/send-otp returns 400 on invalid gmail;
   /auth/register/verify-otp returns 400 with no OTP pending.
"""

import os
import uuid
import requests
import pytest

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or "https://customer-trips.preview.emergentagent.com"
).rstrip("/")
API = f"{BASE_URL}/api"

SUPER_ADMIN_PHONE = "9666888937"
SUPER_ADMIN_PIN = "1111"
ADMIN_PHONE = "9666505054"
ADMIN_PIN = "9666"


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def super_admin(client):
    r = client.post(f"{API}/signin", json={"phone": SUPER_ADMIN_PHONE, "pin": SUPER_ADMIN_PIN})
    assert r.status_code == 200, r.text
    u = r.json()
    assert u["role"] == "super_admin"
    return u


@pytest.fixture(scope="module")
def admin(client):
    r = client.post(f"{API}/signin", json={"phone": ADMIN_PHONE, "pin": ADMIN_PIN})
    assert r.status_code == 200, r.text
    u = r.json()
    assert u["role"] == "admin"
    return u


# ------- Health & Signin -------

class TestHealth:
    def test_root(self, client):
        r = client.get(f"{API}/")
        assert r.status_code == 200

    def test_health(self, client):
        r = client.get(f"{API}/health")
        assert r.status_code == 200
        assert r.json().get("ok") is True


class TestSignin:
    def test_super_admin_login(self, super_admin):
        assert super_admin["phone"] == SUPER_ADMIN_PHONE
        assert super_admin["role"] == "super_admin"

    def test_admin_login(self, admin):
        assert admin["phone"] == ADMIN_PHONE
        assert admin["role"] == "admin"

    def test_wrong_pin_401(self, client):
        r = client.post(f"{API}/signin", json={"phone": ADMIN_PHONE, "pin": "0000"})
        assert r.status_code in (401, 429), r.text

    def test_empty_pin_401(self, client):
        r = client.post(f"{API}/signin", json={"phone": ADMIN_PHONE, "pin": ""})
        assert r.status_code == 401


# ------- REGRESSION #1: businessName backfill on admins -------

class TestBusinessNameBackfill:
    def test_all_admin_rows_have_business_name_field(self, client, super_admin):
        r = client.get(f"{API}/users")
        assert r.status_code == 200, r.text
        users = r.json()
        admin_rows = [u for u in users if u.get("role") in ("admin", "super_admin")]
        assert len(admin_rows) >= 2
        missing = [u for u in admin_rows if "businessName" not in u or u.get("businessName") is None]
        assert not missing, (
            f"Backfill FAILED — {len(missing)} admin row(s) missing businessName: "
            f"{[(u.get('name'), u.get('id')) for u in missing]}"
        )

    def test_sandeep_has_business_name(self, client, super_admin):
        r = client.get(f"{API}/users")
        assert r.status_code == 200
        rows = [u for u in r.json() if u.get("phone") == SUPER_ADMIN_PHONE]
        assert rows, "Sandeep not found in /api/users"
        assert "businessName" in rows[0], f"Sandeep missing businessName key: {rows[0]}"
        assert rows[0].get("businessName") is not None, "Sandeep businessName is None"

    def test_ravi_has_business_name(self, client, super_admin):
        r = client.get(f"{API}/users")
        assert r.status_code == 200
        rows = [u for u in r.json() if u.get("phone") == ADMIN_PHONE]
        assert rows, "Ravi not found in /api/users"
        assert "businessName" in rows[0], f"Ravi missing businessName key: {rows[0]}"
        assert rows[0].get("businessName") is not None, "Ravi businessName is None"

    def test_no_mongo_id_leaks(self, client):
        r = client.get(f"{API}/users")
        assert r.status_code == 200
        for u in r.json():
            assert "_id" not in u, f"_id leaked: {u}"


# ------- REGRESSION #2: POST /api/trips invalid body → 422 -------

class TestTripValidation:
    def test_empty_body_returns_422(self, client):
        r = client.post(f"{API}/trips", json={})
        assert r.status_code == 422, (
            f"Expected 422 for empty body, got {r.status_code}: {r.text[:400]}"
        )
        body = r.json()
        assert "detail" in body, f"422 response missing 'detail': {body}"

    def test_wrong_types_returns_422(self, client):
        # totalCost expected number; passing a string should trip pydantic.
        r = client.post(f"{API}/trips", json={
            "customerId": 12345,     # should be str
            "date": True,            # wrong type
            "materialId": None,      # wrong type
            "totalCost": "not-a-number",
        })
        assert r.status_code == 422, (
            f"Expected 422 for wrong types, got {r.status_code}: {r.text[:400]}"
        )

    def test_missing_required_fields_not_500(self, client):
        # partial body still lacking required fields
        r = client.post(f"{API}/trips", json={"someRandomKey": "x"})
        assert r.status_code != 500, f"got 500: {r.text[:400]}"
        assert r.status_code == 422, r.text[:400]

    def test_valid_minimal_draft_trip_ok(self, client, admin):
        """Sanity: a Trip that satisfies all required model fields still succeeds."""
        payload = {
            "id": str(uuid.uuid4()),
            "createdBy": admin["id"],
            "customerId": "TEST_customer",
            "date": "2026-01-01",
            "materialId": "TEST_material",
            "isDraft": True,
            "status": "draft",
        }
        r = client.post(f"{API}/trips", json=payload)
        assert r.status_code in (200, 201), r.text
        tid = r.json().get("id") or payload["id"]
        client.delete(f"{API}/trips/{tid}")


# ------- OTP registration endpoints -------

class TestOtpRegister:
    def test_send_otp_bad_email_400(self, client):
        r = client.post(f"{API}/auth/register/send-otp", json={"gmail": "not-an-email"})
        assert r.status_code == 400, r.text

    def test_verify_otp_no_pending_400(self, client):
        rand = f"noreqtest{uuid.uuid4().hex[:8]}@example.com"
        r = client.post(f"{API}/auth/register/verify-otp", json={"gmail": rand, "code": "123456"})
        assert r.status_code == 400, r.text
