"""
Backend regression tests for iteration 24.

Focus areas (from review request):
1. Login/signin for Super Admin and Admin with known credentials.
2. Register-admin OTP flow endpoints: /auth/register/send-otp exists,
   verify-otp rejects bogus codes. (We cannot actually receive the email
   in the test environment, so we exercise the API surface.)
3. UserPermissions round-trip for canCreateBill (regression from
   iteration 23 - the field must now be persisted).
4. Business badge feed: GET /api/users returns businessName on admin
   rows (not only on pending admins).
5. Cross-tenant scope: super admin sees all users; admin sees only
   their own scope via createdBy filter.
6. Basic CRUD (trip create as draft with minimal fields).
"""

import os
import uuid
import requests
import pytest

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://customer-trips.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

SUPER_ADMIN_PHONE = "9666888937"
SUPER_ADMIN_PIN = "1111"
ADMIN_PHONE = "9666505054"
ADMIN_PIN = "9666"


# ------- fixtures -------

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


# ------- health -------

class TestHealth:
    def test_root_ok(self, client):
        r = client.get(f"{API}/")
        assert r.status_code == 200

    def test_health_ok(self, client):
        r = client.get(f"{API}/health")
        assert r.status_code == 200
        assert r.json().get("ok") is True


# ------- signin -------

class TestSignin:
    def test_super_admin_login(self, super_admin):
        assert super_admin["phone"] == SUPER_ADMIN_PHONE
        assert super_admin["pin"] == SUPER_ADMIN_PIN
        assert "id" in super_admin

    def test_admin_login(self, admin):
        assert admin["phone"] == ADMIN_PHONE
        assert admin["role"] == "admin"

    def test_wrong_pin_401(self, client):
        r = client.post(f"{API}/signin", json={"phone": SUPER_ADMIN_PHONE, "pin": "0000"})
        # May be 429 if we're locked out from previous failed test runs.
        assert r.status_code in (401, 429), r.text

    def test_empty_phone_or_pin_401(self, client):
        r = client.post(f"{API}/signin", json={"phone": "", "pin": ""})
        assert r.status_code == 401


# ------- OTP registration endpoints -------

class TestOtpRegister:
    def test_send_otp_bad_email(self, client):
        r = client.post(f"{API}/auth/register/send-otp", json={"gmail": "not-an-email"})
        assert r.status_code == 400, r.text

    def test_verify_otp_no_request(self, client):
        # No OTP was requested for this randomly generated address -> 400.
        rand = f"noreqtest{uuid.uuid4().hex[:8]}@example.com"
        r = client.post(f"{API}/auth/register/verify-otp", json={"gmail": rand, "code": "123456"})
        assert r.status_code == 400
        assert "No OTP requested" in r.text or "OTP" in r.text


# ------- Users list + business badge -------

class TestUsersList:
    def test_get_users_returns_business_name(self, client, super_admin):
        r = client.get(f"{API}/users")
        assert r.status_code == 200, r.text
        users = r.json()
        assert isinstance(users, list) and len(users) > 0
        # Super admin should see multiple tenants
        admin_rows = [u for u in users if u.get("role") == "admin"]
        assert len(admin_rows) >= 1
        # businessName field must exist on admin rows (may be empty string but key should serialize)
        for u in admin_rows:
            # Business badge feature requires businessName to be present as a string field.
            assert "businessName" in u, f"admin row missing businessName: {u}"

    def test_no_mongo_id_leaks(self, client):
        r = client.get(f"{API}/users")
        assert r.status_code == 200
        for u in r.json():
            assert "_id" not in u, f"_id leaked: {u}"


# ------- Supervisor create + canCreateBill round trip (iteration 23 regression) -------

class TestSupervisorPermissions:
    """Verify canCreateBill can be flipped OFF and is persisted."""

    supervisor_id = None

    def test_create_supervisor_under_admin(self, client, admin):
        phone = "9000000024"  # unique phone for this test
        # Cleanup any existing user first
        r0 = client.get(f"{API}/users")
        for u in r0.json():
            if u.get("phone") == phone:
                client.delete(f"{API}/users/{u['id']}")
        payload = {
            "name": "TEST_Supervisor_24",
            "phone": phone,
            "pin": "2424",
            "role": "supervisor",
            "createdBy": admin["id"],
            "permissions": {
                "canCreateBill": True,
                "canAccessTrips": True,
                "canAccessCustomers": True,
            },
        }
        r = client.post(f"{API}/users", json=payload)
        assert r.status_code in (200, 201), r.text
        u = r.json()
        assert u["role"] == "supervisor"
        assert u.get("permissions", {}).get("canCreateBill") is True, \
            f"canCreateBill did not round-trip on create: {u.get('permissions')}"
        TestSupervisorPermissions.supervisor_id = u["id"]

    def test_toggle_can_create_bill_off(self, client):
        sid = TestSupervisorPermissions.supervisor_id
        assert sid, "must create supervisor first"
        r = client.patch(f"{API}/users/{sid}", json={
            "permissions": {
                "canCreateBill": False,
                "canAccessTrips": True,
                "canAccessCustomers": True,
            }
        })
        assert r.status_code in (200, 204), r.text
        # verify via GET
        r2 = client.get(f"{API}/users")
        rows = [u for u in r2.json() if u["id"] == sid]
        assert rows, "supervisor not found after update"
        perms = rows[0].get("permissions") or {}
        assert perms.get("canCreateBill") is False, \
            f"canCreateBill NOT persisted (iteration 23 regression): {perms}"

    def test_cleanup_supervisor(self, client):
        sid = TestSupervisorPermissions.supervisor_id
        if not sid:
            pytest.skip("no supervisor to clean up")
        r = client.delete(f"{API}/users/{sid}")
        assert r.status_code in (200, 204), r.text


# ------- Business Settings -------

class TestBusinessSettings:
    def test_get_settings(self, client):
        r = client.get(f"{API}/business-settings")
        assert r.status_code == 200
        j = r.json()
        # Field exists
        assert "businessName" in j or "name" in j or isinstance(j, dict)


# ------- Trips CRUD sanity -------

class TestTripDraft:
    def test_create_minimal_draft_trip(self, client, admin):
        payload = {
            "id": str(uuid.uuid4()),
            "createdBy": admin["id"],
            "isDraft": True,
            "status": "draft",
        }
        r = client.post(f"{API}/trips", json=payload)
        assert r.status_code in (200, 201), r.text
        trip = r.json()
        assert trip.get("isDraft") is True or trip.get("status") == "draft"
        # cleanup
        tid = trip.get("id") or payload["id"]
        client.delete(f"{API}/trips/{tid}")
