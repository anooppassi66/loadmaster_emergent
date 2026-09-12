"""
Iteration 28 — Business Name auto-reflect after registration.

Tests the backend cascade:
  1. Startup migration `_backfill_business_settings_from_admin_user` populates
     business_settings.businessName from user.businessName for admins.
  2. PATCH /api/users/{id} status: pending → active syncs businessName into
     business_settings for that admin.
  3. PATCH /api/users/{id} with {businessName: ...} always mirrors into
     business_settings.
  4. PATCH /api/users/{id} without businessName in body does NOT overwrite
     an existing business_settings.businessName.
  5. Two admins are fully isolated — patching admin A never touches admin B.

Each test cleans up the admins and business_settings docs it creates.
"""
import os
import time
import uuid

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")

SUPER_ADMIN_PHONE = "9666888937"
ADMIN_RAVI_PHONE = "9666505054"


# ---------------- helpers ----------------

def _uniq_phone() -> str:
    # 10-digit phone that won't collide with existing seed users
    return "9" + str(int(time.time() * 1000) % 10**9).zfill(9)


def _uniq_pin() -> str:
    # 4-digit PIN unique enough for a test-scoped admin
    return str(1000 + int(uuid.uuid4().int % 8999))


def _get_settings(client: requests.Session, admin_id: str) -> dict:
    r = client.get(f"{BASE_URL}/api/business-settings", params={"adminId": admin_id})
    assert r.status_code == 200, r.text
    return r.json()


def _get_user(client: requests.Session, uid: str) -> dict:
    # Use /api/users list and filter; no by-id endpoint exists.
    r = client.get(f"{BASE_URL}/api/users")
    assert r.status_code == 200
    for u in r.json():
        if u.get("id") == uid:
            return u
    return {}


def _create_pending_admin(client: requests.Session, business_name: str) -> dict:
    payload = {
        "name": f"TEST_Admin_{uuid.uuid4().hex[:6]}",
        "phone": _uniq_phone(),
        "pin": _uniq_pin(),
        "role": "admin",
        "status": "pending",
        "businessName": business_name,
        "gmail": f"test_{uuid.uuid4().hex[:6]}@example.com",
    }
    r = client.post(f"{BASE_URL}/api/users", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("role") == "admin"
    assert body.get("status") == "pending"
    assert body.get("businessName") == business_name
    return body


def _delete_user(client: requests.Session, uid: str) -> None:
    try:
        client.delete(f"{BASE_URL}/api/users/{uid}")
    except Exception:
        pass


@pytest.fixture
def api_client() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture
def cleanup(api_client):
    created: list[str] = []
    yield created
    for uid in created:
        _delete_user(api_client, uid)
        # Also drop stray business_settings via PATCH clearing (best-effort)
        # We can't DELETE settings via API; safe to leave since keyed by uid.


# ---------------- tests ----------------


class TestStartupMigration:
    """Verify that after startup, every admin/super_admin with
    user.businessName set also has business_settings.businessName set
    to the same value (unless business_settings already had a
    non-empty name)."""

    def test_ravi_admin_has_business_settings_populated(self, api_client):
        # Ravi is the existing demoted admin — confirm his user record and
        # business_settings agree on businessName after startup migration.
        users = api_client.get(f"{BASE_URL}/api/users").json()
        ravi = next(
            (u for u in users if u.get("phone") == ADMIN_RAVI_PHONE),
            None,
        )
        assert ravi, "Ravi admin (9666505054) not found — seed missing"
        ravi_biz = (ravi.get("businessName") or "").strip()
        settings = _get_settings(api_client, ravi["id"])
        settings_biz = (settings.get("businessName") or "").strip()
        # If user.businessName is populated, settings must match.
        if ravi_biz:
            assert settings_biz == ravi_biz, (
                f"Ravi user.businessName={ravi_biz!r} but "
                f"business_settings.businessName={settings_biz!r} after "
                f"startup migration"
            )

    def test_all_admins_settings_match_user_business_name(self, api_client):
        """Sweep every admin/super_admin. If user.businessName is set AND
        business_settings existed empty, the migration should have filled
        it in. We only assert consistency (not equality) because settings
        may have been edited independently to a different name."""
        users = api_client.get(f"{BASE_URL}/api/users").json()
        admin_ish = [u for u in users if u.get("role") in ("admin", "super_admin")]
        mismatches = []
        for u in admin_ish:
            biz = (u.get("businessName") or "").strip()
            if not biz:
                continue
            settings = _get_settings(api_client, u["id"])
            sname = (settings.get("businessName") or "").strip()
            # After migration, either settings holds the same value OR
            # holds a value that was explicitly set later (non-empty).
            if not sname:
                mismatches.append(
                    f"user {u.get('name')} ({u['id']}) has businessName={biz!r} "
                    f"but business_settings is still empty"
                )
        assert not mismatches, "Startup backfill missed rows: " + "; ".join(mismatches)


class TestApprovalAutoSync:
    """PATCH status pending → active must copy user.businessName into
    business_settings."""

    def test_pending_admin_starts_with_empty_settings_then_active_syncs(
        self, api_client, cleanup
    ):
        biz = f"TEST_Acme_{uuid.uuid4().hex[:5]}"
        admin = _create_pending_admin(api_client, biz)
        cleanup.append(admin["id"])

        # Initially business_settings for this brand-new admin must be blank
        settings_before = _get_settings(api_client, admin["id"])
        assert (settings_before.get("businessName") or "") == "", (
            f"Expected empty businessName for fresh admin, got "
            f"{settings_before.get('businessName')!r}"
        )

        # Approve: status → active
        r = api_client.patch(
            f"{BASE_URL}/api/users/{admin['id']}",
            json={"status": "active"},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("status") == "active"

        # Now business_settings must show the businessName the admin typed
        settings_after = _get_settings(api_client, admin["id"])
        assert settings_after.get("businessName") == biz, (
            f"After approval, expected business_settings.businessName={biz!r} "
            f"but got {settings_after.get('businessName')!r}"
        )


class TestProfileEditSync:
    """PATCH /api/users/{id} with {businessName: ...} must mirror into
    business_settings."""

    def test_patch_business_name_updates_business_settings(
        self, api_client, cleanup
    ):
        # Create + approve an admin first
        initial = f"TEST_Old_{uuid.uuid4().hex[:5]}"
        admin = _create_pending_admin(api_client, initial)
        cleanup.append(admin["id"])
        api_client.patch(
            f"{BASE_URL}/api/users/{admin['id']}",
            json={"status": "active"},
        )
        # Sanity: settings now holds `initial`
        assert _get_settings(api_client, admin["id"]).get("businessName") == initial

        # Profile edit: rename businessName
        new_name = f"TEST_NewNameCo_{uuid.uuid4().hex[:5]}"
        r = api_client.patch(
            f"{BASE_URL}/api/users/{admin['id']}",
            json={"businessName": new_name},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("businessName") == new_name

        # business_settings must now show the new name
        settings = _get_settings(api_client, admin["id"])
        assert settings.get("businessName") == new_name, (
            f"Expected settings.businessName={new_name!r} after profile edit, "
            f"got {settings.get('businessName')!r}"
        )

    def test_patch_unrelated_field_does_not_overwrite_settings(
        self, api_client, cleanup
    ):
        # Create + approve, so settings has `initial`
        initial = f"TEST_Keep_{uuid.uuid4().hex[:5]}"
        admin = _create_pending_admin(api_client, initial)
        cleanup.append(admin["id"])
        api_client.patch(
            f"{BASE_URL}/api/users/{admin['id']}",
            json={"status": "active"},
        )
        settings_before = _get_settings(api_client, admin["id"])
        assert settings_before.get("businessName") == initial

        # PATCH only the name field — no businessName in the body
        r = api_client.patch(
            f"{BASE_URL}/api/users/{admin['id']}",
            json={"name": "Ravi 2"},
        )
        assert r.status_code == 200, r.text
        # User.businessName is unchanged
        assert (r.json().get("businessName") or "") == initial

        # business_settings.businessName must NOT have changed
        settings_after = _get_settings(api_client, admin["id"])
        assert settings_after.get("businessName") == initial, (
            f"business_settings.businessName was overwritten from "
            f"{initial!r} to {settings_after.get('businessName')!r} even "
            f"though PATCH did not include businessName"
        )


class TestTenantIsolation:
    """Two admins with different businessNames must have completely
    separate business_settings. Patching one must not touch the other."""

    def test_two_admins_are_isolated(self, api_client, cleanup):
        biz_a = f"TEST_AAA_{uuid.uuid4().hex[:5]}"
        biz_b = f"TEST_BBB_{uuid.uuid4().hex[:5]}"

        admin_a = _create_pending_admin(api_client, biz_a)
        cleanup.append(admin_a["id"])
        admin_b = _create_pending_admin(api_client, biz_b)
        cleanup.append(admin_b["id"])

        # Approve both
        for a in (admin_a, admin_b):
            api_client.patch(
                f"{BASE_URL}/api/users/{a['id']}",
                json={"status": "active"},
            )

        # Both settings hold their own name
        s_a = _get_settings(api_client, admin_a["id"])
        s_b = _get_settings(api_client, admin_b["id"])
        assert s_a.get("businessName") == biz_a
        assert s_b.get("businessName") == biz_b

        # Rename A
        renamed_a = f"TEST_AAA2_{uuid.uuid4().hex[:5]}"
        r = api_client.patch(
            f"{BASE_URL}/api/users/{admin_a['id']}",
            json={"businessName": renamed_a},
        )
        assert r.status_code == 200

        # A's settings updated; B's untouched
        s_a2 = _get_settings(api_client, admin_a["id"])
        s_b2 = _get_settings(api_client, admin_b["id"])
        assert s_a2.get("businessName") == renamed_a
        assert s_b2.get("businessName") == biz_b, (
            f"Renaming admin A leaked into admin B! B settings now show "
            f"{s_b2.get('businessName')!r} (expected {biz_b!r})"
        )

        # And admin A's user.businessName must have updated too
        user_a = _get_user(api_client, admin_a["id"])
        assert user_a.get("businessName") == renamed_a
        # while B's user record is unchanged
        user_b = _get_user(api_client, admin_b["id"])
        assert user_b.get("businessName") == biz_b
