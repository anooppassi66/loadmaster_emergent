"""Backend tests for Admin OTP registration + pending activation flow."""
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def test_phone():
    # Unique phone to avoid collisions across reruns
    return f"99{int(time.time()) % 100000000:08d}"


@pytest.fixture(scope="module")
def created_user_id(api_client, test_phone):
    """Create a pending admin via POST /api/users and return the id."""
    payload = {
        "name": "TEST_PendingAdmin",
        "phone": test_phone,
        "pin": "4321",
        "role": "admin",
        "status": "pending",
        "gmail": "delivered@resend.dev",
        "securityQuestion": "What is your mother's name?",
        "securityAnswer": "test",
    }
    r = api_client.post(f"{API}/users", json=payload)
    assert r.status_code in (200, 201), f"create pending failed: {r.status_code} {r.text}"
    body = r.json()
    assert body["status"] == "pending"
    assert body["gmail"] == "delivered@resend.dev"
    uid = body["id"]
    yield uid
    # teardown
    try:
        api_client.delete(f"{API}/users/{uid}")
    except Exception:
        pass


# ---------- OTP endpoints ----------

def test_send_otp_valid_email(api_client):
    r = api_client.post(f"{API}/auth/register/send-otp",
                        json={"gmail": "delivered@resend.dev"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("ok") is True
    assert body.get("expiresIn") == 60


def test_send_otp_invalid_email(api_client):
    r = api_client.post(f"{API}/auth/register/send-otp",
                        json={"gmail": "not-an-email"})
    assert r.status_code == 400


def test_verify_otp_wrong_code(api_client):
    # ensure an OTP exists for this address first
    api_client.post(f"{API}/auth/register/send-otp",
                    json={"gmail": "delivered@resend.dev"})
    r = api_client.post(f"{API}/auth/register/verify-otp",
                        json={"gmail": "delivered@resend.dev", "code": "000000"})
    assert r.status_code == 400
    assert "Incorrect OTP" in r.text


# ---------- Pending → active gating ----------

def test_pending_admin_persisted(api_client, created_user_id):
    r = api_client.get(f"{API}/users")
    assert r.status_code == 200
    match = next((u for u in r.json() if u["id"] == created_user_id), None)
    assert match is not None
    assert match["status"] == "pending"
    assert match["gmail"] == "delivered@resend.dev"


def test_signin_pending_returns_403(api_client, test_phone):
    r = api_client.post(f"{API}/signin",
                        json={"phone": test_phone, "pin": "4321"})
    assert r.status_code == 403, r.text
    assert "awaiting Super Admin approval" in r.text


def test_activate_then_signin_succeeds(api_client, created_user_id, test_phone):
    r = api_client.patch(f"{API}/users/{created_user_id}",
                         json={"status": "active"})
    assert r.status_code == 200
    assert r.json()["status"] == "active"

    r2 = api_client.post(f"{API}/signin",
                         json={"phone": test_phone, "pin": "4321"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["id"] == created_user_id


def test_reject_disables_signin(api_client, created_user_id, test_phone):
    r = api_client.patch(f"{API}/users/{created_user_id}",
                         json={"status": "rejected", "disabled": True})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "rejected"
    assert body["disabled"] is True

    r2 = api_client.post(f"{API}/signin",
                         json={"phone": test_phone, "pin": "4321"})
    assert r2.status_code == 403
    # Disabled check runs before status check → message mentions disabled
    text = r2.text.lower()
    assert "disabled" in text or "rejected" in text or "not approved" in text
