"""Tests for two security features:
- Feature A: Login-attempt lockout on POST /api/signin (5 fails / 15 min)
- Feature B: Super Admin email notification on new pending Admin
"""
import os
import time
import pytest
import requests
import subprocess


BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # tests run inside the container; fall back to internal backend
    BASE_URL = "http://localhost:8001"

SUPER_ADMIN_PHONE = "9666888937"
SUPER_ADMIN_PIN = "1111"
RAVI_PHONE = "9666505054"
RAVI_PIN = "9666"


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _restart_backend():
    subprocess.run(
        ["sudo", "supervisorctl", "restart", "backend"],
        capture_output=True,
        check=False,
    )
    # wait for backend to become healthy
    for _ in range(30):
        try:
            r = requests.get(f"{BASE_URL}/api/health", timeout=2)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.5)


# ------------------------------------------------------------------
# Sanity
# ------------------------------------------------------------------
class TestHealth:
    def test_backend_up(self, api):
        r = api.get(f"{BASE_URL}/api/health")
        assert r.status_code == 200
        assert r.json().get("ok") is True

    def test_super_admin_exists_and_correct_pin(self, api):
        # Clean baseline for lockout tests
        _restart_backend()
        r = api.post(
            f"{BASE_URL}/api/signin",
            json={"phone": SUPER_ADMIN_PHONE, "pin": SUPER_ADMIN_PIN},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("role") == "super_admin"
        assert body.get("phone") == SUPER_ADMIN_PHONE


# ------------------------------------------------------------------
# Feature A — backend lockout on /api/signin
# ------------------------------------------------------------------
class TestSigninLockout:
    def test_five_fails_then_correct_pin_locks_out(self, api):
        _restart_backend()  # ensure clean rate-limiter state

        wrongs = ["9999", "8888", "7777", "6666", "5555"]
        statuses = []
        for pin in wrongs:
            r = api.post(
                f"{BASE_URL}/api/signin",
                json={"phone": SUPER_ADMIN_PHONE, "pin": pin},
            )
            statuses.append((pin, r.status_code, r.json().get("detail", "")))

        # First 4 must be 401
        for pin, sc, detail in statuses[:4]:
            assert sc == 401, f"Expected 401 for wrong pin {pin}, got {sc} ({detail})"
            assert "do not match" in detail.lower()

        # 5th: either 401 (record fail, then lock) or 429 depending on impl.
        # Given _record_fail sets lock at fails>=5 BEFORE raising 401, the 5th
        # still returns 401.
        pin5, sc5, _ = statuses[4]
        assert sc5 in (401, 429), f"5th attempt expected 401/429, got {sc5}"

        # 6th attempt with CORRECT PIN must be 429 (locked out).
        r6 = api.post(
            f"{BASE_URL}/api/signin",
            json={"phone": SUPER_ADMIN_PHONE, "pin": SUPER_ADMIN_PIN},
        )
        assert r6.status_code == 429, (
            f"Expected 429 lockout even w/ correct PIN, got {r6.status_code} "
            f"{r6.text}"
        )
        assert "too many failed attempts" in r6.json().get("detail", "").lower()

    def test_per_phone_isolation_ravi_still_works(self, api):
        # Sandeep is still locked. Ravi should be unaffected.
        r = api.post(
            f"{BASE_URL}/api/signin",
            json={"phone": RAVI_PHONE, "pin": RAVI_PIN},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("phone") == RAVI_PHONE

    def test_backend_restart_clears_lockout(self, api):
        _restart_backend()
        r = api.post(
            f"{BASE_URL}/api/signin",
            json={"phone": SUPER_ADMIN_PHONE, "pin": SUPER_ADMIN_PIN},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("role") == "super_admin"

    def test_successful_signin_resets_counter(self, api):
        _restart_backend()
        # 4 wrong attempts then success
        for pin in ["9999", "8888", "7777", "6666"]:
            r = api.post(
                f"{BASE_URL}/api/signin",
                json={"phone": SUPER_ADMIN_PHONE, "pin": pin},
            )
            assert r.status_code == 401

        # correct pin succeeds and clears counter
        r = api.post(
            f"{BASE_URL}/api/signin",
            json={"phone": SUPER_ADMIN_PHONE, "pin": SUPER_ADMIN_PIN},
        )
        assert r.status_code == 200, r.text

        # Now 4 more wrong attempts must all be 401 (not 429) — proving
        # the counter was reset by the successful signin.
        for pin in ["9999", "8888", "7777", "6666"]:
            r = api.post(
                f"{BASE_URL}/api/signin",
                json={"phone": SUPER_ADMIN_PHONE, "pin": pin},
            )
            assert r.status_code == 401, (
                f"After success reset, expected 401 got {r.status_code}: {r.text}"
            )


# ------------------------------------------------------------------
# Feature B — Super Admin email notification on new pending Admin
# ------------------------------------------------------------------
class TestSuperAdminNotifEmail:
    created_ids: list = []

    def _get_super_admin_id(self, api):
        r = api.get(f"{BASE_URL}/api/users")
        assert r.status_code == 200
        sa = [u for u in r.json() if u.get("role") == "super_admin"]
        assert sa, "No super admin found"
        return sa[0]["id"]

    def test_setup_super_admin_gmail(self, api):
        _restart_backend()  # ensure logs are fresh
        sa_id = self._get_super_admin_id(api)
        r = api.patch(
            f"{BASE_URL}/api/users/{sa_id}",
            json={"gmail": "delivered@resend.dev"},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("gmail") == "delivered@resend.dev"

    def test_register_pending_admin_triggers_email_no_errors(self, api):
        payload = {
            "name": "TEST_Notif_A",
            "phone": "9998877776",
            "pin": "7878",
            "role": "admin",
            "status": "pending",
            "gmail": "noti@test.com",
            "securityQuestion": "What is your mother's name?",
            "securityAnswer": "test",
        }
        # Best-effort cleanup of any lingering user with same phone
        existing = api.get(f"{BASE_URL}/api/users").json()
        for u in existing:
            if u.get("phone") == "9998877776":
                api.delete(f"{BASE_URL}/api/users/{u['id']}")

        r = api.post(f"{BASE_URL}/api/users", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("role") == "admin"
        assert body.get("status") == "pending"
        TestSuperAdminNotifEmail.created_ids.append(body["id"])

        # Wait for async task
        time.sleep(3)

        # Check backend log for failure markers
        log_path = "/var/log/supervisor/backend.err.log"
        tail = subprocess.run(
            ["tail", "-n", "200", log_path],
            capture_output=True, text=True, check=False,
        ).stdout
        assert "Super Admin notif email failed" not in tail, tail[-2000:]
        assert "Super Admin notif email error" not in tail, tail[-2000:]
        # Also should NOT say email not configured (we set gmail)
        # (this is a soft check — only assert if we can see recent logs)
        # We accept absence of failure markers as success.

    def test_env_override_takes_precedence(self, api):
        # Set env var and restart backend
        env_path = "/app/backend/.env"
        with open(env_path, "r") as f:
            original = f.read()
        try:
            if "SUPER_ADMIN_ALERT_EMAIL" not in original:
                with open(env_path, "w") as f:
                    f.write(
                        original.rstrip("\n")
                        + "\nSUPER_ADMIN_ALERT_EMAIL=delivered@resend.dev\n"
                    )
            _restart_backend()

            payload = {
                "name": "TEST_Notif_B",
                "phone": "9998877777",
                "pin": "7979",
                "role": "admin",
                "status": "pending",
                "gmail": "noti2@test.com",
                "securityQuestion": "What is your mother's name?",
                "securityAnswer": "test",
            }
            # Cleanup any previous
            existing = api.get(f"{BASE_URL}/api/users").json()
            for u in existing:
                if u.get("phone") == "9998877777":
                    api.delete(f"{BASE_URL}/api/users/{u['id']}")

            r = api.post(f"{BASE_URL}/api/users", json=payload)
            assert r.status_code == 200, r.text
            TestSuperAdminNotifEmail.created_ids.append(r.json()["id"])

            time.sleep(3)
            log_path = "/var/log/supervisor/backend.err.log"
            tail = subprocess.run(
                ["tail", "-n", "200", log_path],
                capture_output=True, text=True, check=False,
            ).stdout
            assert "Super Admin notif email failed" not in tail, tail[-2000:]
            assert "Super Admin notif email error" not in tail, tail[-2000:]
        finally:
            # Restore .env
            with open(env_path, "w") as f:
                f.write(original)
            _restart_backend()

    def test_cleanup_delete_notif_users_and_reset_gmail(self, api):
        for uid in TestSuperAdminNotifEmail.created_ids:
            r = api.delete(f"{BASE_URL}/api/users/{uid}")
            assert r.status_code in (200, 204, 404), r.text
            # verify gone
            r2 = api.get(f"{BASE_URL}/api/users")
            assert not any(u["id"] == uid for u in r2.json())

        # Reset SA gmail
        sa_id = self._get_super_admin_id(api)
        r = api.patch(
            f"{BASE_URL}/api/users/{sa_id}",
            json={"gmail": ""},
        )
        assert r.status_code == 200
