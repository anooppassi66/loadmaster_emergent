# Super Admin Two-Factor Authentication (Email OTP) backend tests
import os
import sys
import subprocess
import time
from pathlib import Path

import pytest
import requests

BASE_URL = "http://localhost:8001"


@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def super_admin(api_client):
    r = api_client.get(f"{BASE_URL}/api/users")
    assert r.status_code == 200
    users = r.json()
    sa = next((u for u in users if u.get("role") == "super_admin"), None)
    assert sa is not None, "No super_admin user found"
    return sa


@pytest.fixture(scope="module")
def ravi_admin(api_client):
    r = api_client.get(f"{BASE_URL}/api/users")
    users = r.json()
    ravi = next((u for u in users if u.get("phone") == "9666505054"), None)
    assert ravi is not None, "Ravi admin not found"
    return ravi


# -------- Feature: 2FA send --------

def test_1_set_sa_gmail(api_client, super_admin):
    """Set SA gmail to delivered@resend.dev for testing."""
    r = api_client.patch(
        f"{BASE_URL}/api/users/{super_admin['id']}",
        json={"gmail": "delivered@resend.dev"},
    )
    assert r.status_code == 200
    assert r.json().get("gmail") == "delivered@resend.dev"


def test_2_send_2fa_success(api_client, super_admin):
    """POST /api/2fa/send should return ok, expiresIn 300, masked email."""
    r = api_client.post(
        f"{BASE_URL}/api/2fa/send",
        json={"userId": super_admin["id"], "deviceId": "device-A"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data.get("ok") is True
    assert data.get("expiresIn") == 300
    delivered = data.get("deliveredTo", "")
    # Should look like d***@resend.dev
    assert "***@resend.dev" in delivered
    assert delivered.startswith("d***@")


# -------- Feature: 2FA verify --------

def test_3_verify_wrong_code(api_client, super_admin):
    """POST /api/2fa/verify with wrong code returns 400 'Incorrect verification code'."""
    r = api_client.post(
        f"{BASE_URL}/api/2fa/verify",
        json={
            "userId": super_admin["id"],
            "deviceId": "device-A",
            "code": "000000",
        },
    )
    assert r.status_code == 400
    assert "Incorrect verification code" in r.json().get("detail", "")


def test_4_verify_correct_code_via_store(api_client, super_admin):
    """Read the code out of _2FA_STORE via the running backend python
    and successfully verify."""
    # Since backend is a separate process, we read via a python script that
    # imports the same module. The _2FA_STORE is process-local though —
    # so we need to talk to the same process. We use requests to trigger
    # then peek. Actually, the process is separate: we can't share memory.
    # Workaround: Send a fresh code, then grep backend logs OR patch _gen_otp
    # via a debug endpoint. Neither exists.
    #
    # Alternative: exec into the backend python process to read _2FA_STORE.
    # Since supervisor runs uvicorn as a subprocess, we can attach via
    # gdb-style tricks. Instead, we monkey-patch _gen_otp at module level
    # inline in backend by editing a temporary shim.
    #
    # Simplest reliable path: use TestClient by importing app in-process.
    # This gives us access to the SAME _2FA_STORE.
    sys.path.insert(0, "/app/backend")
    from unittest.mock import patch
    from fastapi.testclient import TestClient
    import server

    with TestClient(server.app) as client:
        with patch("server._gen_otp", return_value="424242"):
            r = client.post(
                "/api/2fa/send",
                json={"userId": super_admin["id"], "deviceId": "device-B"},
            )
            assert r.status_code == 200, r.text
            assert r.json().get("deliveredTo", "").startswith("d***@")

        # Now verify with the mocked code
        r = client.post(
            "/api/2fa/verify",
            json={
                "userId": super_admin["id"],
                "deviceId": "device-B",
                "code": "424242",
            },
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        user = data.get("user") or {}
        assert "device-B" in (user.get("trustedDevices") or [])


# -------- Feature: 2FA denied for non-super-admin --------

def test_5_send_2fa_non_super_admin(api_client, ravi_admin):
    """Non super admin gets 400 '2FA is only enabled for the Super Admin'."""
    r = api_client.post(
        f"{BASE_URL}/api/2fa/send",
        json={"userId": ravi_admin["id"], "deviceId": "device-X"},
    )
    assert r.status_code == 400
    assert "Super Admin" in r.json().get("detail", "")


# -------- Feature: no gmail on SA --------

def test_6_send_2fa_no_gmail(api_client, super_admin):
    """When SA has no gmail and no SUPER_ADMIN_ALERT_EMAIL env, 400
    'No Gmail on file for 2FA'."""
    # Ensure env override is unset
    _remove_env_var("SUPER_ADMIN_ALERT_EMAIL")
    _restart_backend()
    # Direct mongo update to null out gmail (PATCH filters out None values)
    _mongo_unset_field(super_admin["id"], "gmail")
    time.sleep(1)

    r = api_client.post(
        f"{BASE_URL}/api/2fa/send",
        json={"userId": super_admin["id"], "deviceId": "device-C"},
    )
    assert r.status_code == 400, r.text
    assert "No Gmail on file for 2FA" in r.json().get("detail", "")


# -------- Feature: env override kicks in --------

def test_7_send_2fa_env_override(api_client, super_admin):
    """Set SUPER_ADMIN_ALERT_EMAIL env; restart backend; expect 200 even
    when SA has no gmail."""
    _set_env_var("SUPER_ADMIN_ALERT_EMAIL", "delivered@resend.dev")
    _restart_backend()

    r = api_client.post(
        f"{BASE_URL}/api/2fa/send",
        json={"userId": super_admin["id"], "deviceId": "device-D"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data.get("ok") is True
    assert "***@resend.dev" in data.get("deliveredTo", "")


# -------- Cleanup --------

def test_8_cleanup(api_client, super_admin):
    """Restore SA gmail to delivered@resend.dev and clear trustedDevices;
    remove env override."""
    _remove_env_var("SUPER_ADMIN_ALERT_EMAIL")
    _restart_backend()
    r = api_client.patch(
        f"{BASE_URL}/api/users/{super_admin['id']}",
        json={"gmail": "delivered@resend.dev"},
    )
    assert r.status_code == 200
    # Strip trustedDevices via direct mongo update (PATCH filters None)
    _mongo_unset_field(super_admin["id"], "trustedDevices")


# -------- helpers --------

ENV_PATH = "/app/backend/.env"


def _set_env_var(key: str, value: str) -> None:
    p = Path(ENV_PATH)
    lines = p.read_text().splitlines()
    out = []
    seen = False
    for ln in lines:
        if ln.startswith(f"{key}="):
            out.append(f"{key}={value}")
            seen = True
        else:
            out.append(ln)
    if not seen:
        out.append(f"{key}={value}")
    p.write_text("\n".join(out) + "\n")


def _remove_env_var(key: str) -> None:
    p = Path(ENV_PATH)
    if not p.exists():
        return
    lines = [ln for ln in p.read_text().splitlines() if not ln.startswith(f"{key}=")]
    p.write_text("\n".join(lines) + "\n")


def _restart_backend() -> None:
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"], check=False)
    # Wait for backend to come up
    for _ in range(30):
        try:
            r = requests.get(f"{BASE_URL}/api/health", timeout=2)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.5)


def _mongo_unset_field(user_id: str, field: str) -> None:
    """Direct mongo update since PATCH endpoint filters out None values."""
    import pymongo
    mongo_url = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
    db_name = os.environ.get("DB_NAME", "test_database")
    c = pymongo.MongoClient(mongo_url)
    c[db_name].users.update_one({"id": user_id}, {"$unset": {field: ""}})
    c.close()
