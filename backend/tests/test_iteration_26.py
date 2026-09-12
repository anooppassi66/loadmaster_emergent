"""Iteration 26 — Admin Disable & Supervisor Access Control.

Verifies:
  1. Disabling an admin cascades disabled=true to their supervisors only.
  2. Disabled admin/supervisor is blocked (403 + standard message) at the
     backend from POST/PATCH/DELETE on business resources.
  3. Missing X-User-Id header keeps working (legacy/bootstrap paths).
  4. Re-enabling admin cascades disabled=false to their supervisors and
     allows mutations again.
  5. Other admins/supervisors are unaffected while Ravi is disabled.
  6. Existing rows are preserved across the disable/enable cycle.
"""
from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")

DISABLED_MSG = "Account Disabled. Please contact Super Admin."


# ---------- helpers ----------

def _get_users(s: requests.Session) -> List[Dict[str, Any]]:
    r = s.get(f"{BASE_URL}/api/users", timeout=30)
    assert r.status_code == 200, r.text
    return r.json()


def _find_by_phone(users: List[Dict[str, Any]], phone_last10: str) -> Optional[Dict[str, Any]]:
    for u in users:
        p = "".join(ch for ch in (u.get("phone") or "") if ch.isdigit())
        if p.endswith(phone_last10):
            return u
    return None


def _patch_user(s: requests.Session, uid: str, body: Dict[str, Any]) -> requests.Response:
    return s.patch(f"{BASE_URL}/api/users/{uid}", json=body, timeout=30)


def _sample_trip_body(customer_id: str, material_id: str) -> Dict[str, Any]:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return {
        "customerId": customer_id,
        "materialId": material_id,
        "date": today,
        "quantity": 1,
        "rate": 100,
        "amount": 100,
        "status": "draft",  # keep as draft so tests can clean up softly
    }


def _first_existing_ref(rows: List[Dict[str, Any]]) -> Optional[str]:
    for r in rows:
        if not r.get("deleted"):
            return r.get("id")
    return None


# ---------- fixtures ----------

@pytest.fixture(scope="module")
def api() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def ctx(api: requests.Session):
    """Resolve Ravi (admin), Sandeep (super_admin), and pick / create
    a supervisor under Ravi. Also grab a valid customerId + materialId so
    trip mutation tests have a realistic body. Cleans up at teardown by
    re-enabling Ravi and deleting the temp supervisor if we created one."""
    users = _get_users(api)
    ravi = _find_by_phone(users, "9666505054")
    sandeep = _find_by_phone(users, "9666888937")
    assert ravi, "Ravi (9666505054) admin must exist for this test suite"
    assert sandeep, "Sandeep (9666888937) super_admin must exist for this test suite"
    assert ravi.get("role") == "admin", f"Ravi must be admin, got {ravi.get('role')}"

    # Ensure we have at least one supervisor under Ravi.
    ravi_supervisors = [
        u for u in users
        if u.get("role") == "supervisor" and u.get("createdBy") == ravi["id"]
    ]
    created_supervisor_id: Optional[str] = None
    if not ravi_supervisors:
        unique = uuid.uuid4().hex[:6]
        payload = {
            "name": f"TEST_SupCascade_{unique}",
            "phone": f"9000{unique[:6]}",
            "pin": str(1000 + (int(unique, 16) % 8999)),
            "role": "supervisor",
            "createdBy": ravi["id"],
        }
        r = api.post(f"{BASE_URL}/api/users", json=payload, timeout=30)
        assert r.status_code == 200, f"Could not seed supervisor: {r.status_code} {r.text}"
        created_supervisor_id = r.json()["id"]
        ravi_supervisors = [r.json()]

    supervisor = ravi_supervisors[0]

    # Grab a valid customer + material (any tenant is fine — we just need
    # ids that pass the Trip model's required-field check).
    customers = api.get(f"{BASE_URL}/api/customers", timeout=30).json()
    materials = api.get(f"{BASE_URL}/api/materials", timeout=30).json()
    customer_id = _first_existing_ref(customers)
    material_id = _first_existing_ref(materials)

    # If no customer/material exists (fresh env), seed one each — no
    # X-User-Id so we bypass the disabled check during setup.
    if not customer_id:
        r = api.post(
            f"{BASE_URL}/api/customers",
            json={"name": f"TEST_CustCascade_{uuid.uuid4().hex[:6]}"},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        customer_id = r.json()["id"]
    if not material_id:
        r = api.post(
            f"{BASE_URL}/api/materials",
            json={"name": f"TEST_MatCascade_{uuid.uuid4().hex[:6]}"},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        material_id = r.json()["id"]

    state = {
        "ravi_id": ravi["id"],
        "sandeep_id": sandeep["id"],
        "supervisor_id": supervisor["id"],
        "customer_id": customer_id,
        "material_id": material_id,
        "created_supervisor_id": created_supervisor_id,
        "trip_ids_to_cleanup": [],
    }
    yield state

    # ---------- teardown ----------
    # Always try to re-enable Ravi so subsequent runs work.
    try:
        _patch_user(api, state["ravi_id"], {"disabled": False})
    except Exception:
        pass
    # Delete temp supervisor we created (leave existing supervisors alone).
    if state.get("created_supervisor_id"):
        try:
            api.delete(f"{BASE_URL}/api/users/{state['created_supervisor_id']}", timeout=30)
        except Exception:
            pass
    # Soft-delete any trip rows created during the tests.
    for tid in state["trip_ids_to_cleanup"]:
        try:
            api.delete(f"{BASE_URL}/api/trips/{tid}", timeout=30)
        except Exception:
            pass


# ---------- tests ----------

class TestCascadeDisable:
    """Setup + verify disable propagates to supervisors under Ravi."""

    def test_disable_admin_cascades_to_own_supervisors(self, api, ctx):
        # Snapshot other admins' supervisors before the flip so we can
        # verify they don't get touched.
        users_before = _get_users(api)
        other_sup_state_before = {
            u["id"]: bool(u.get("disabled"))
            for u in users_before
            if u.get("role") == "supervisor" and u.get("createdBy") != ctx["ravi_id"]
        }

        r = _patch_user(api, ctx["ravi_id"], {"disabled": True})
        assert r.status_code == 200, r.text
        assert r.json().get("disabled") is True

        users_after = _get_users(api)
        ravi_supers = [
            u for u in users_after
            if u.get("role") == "supervisor" and u.get("createdBy") == ctx["ravi_id"]
        ]
        assert ravi_supers, "Expected at least one supervisor under Ravi"
        for s in ravi_supers:
            assert s.get("disabled") is True, (
                f"Supervisor {s.get('id')} under Ravi should cascade to disabled=true"
            )

        # Other admins' supervisors must be untouched.
        for u in users_after:
            if u.get("role") == "supervisor" and u.get("createdBy") != ctx["ravi_id"]:
                assert bool(u.get("disabled")) == other_sup_state_before.get(u["id"], False), (
                    f"Supervisor {u['id']} under different admin was affected by Ravi's disable"
                )


class TestBlockedMutations:
    """Disabled admin (Ravi) and cascaded supervisor must be blocked with
    403 + standard message on every business mutation."""

    def _assert_disabled(self, r: requests.Response):
        assert r.status_code == 403, f"Expected 403, got {r.status_code}: {r.text}"
        try:
            body = r.json()
        except Exception:
            pytest.fail(f"Non-JSON 403 body: {r.text!r}")
        assert body.get("detail") == DISABLED_MSG, (
            f"Wrong detail: {body.get('detail')!r} (expected {DISABLED_MSG!r})"
        )

    def test_disabled_admin_post_trip_blocked(self, api, ctx):
        r = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            headers={"X-User-Id": ctx["ravi_id"]},
            timeout=30,
        )
        self._assert_disabled(r)

    def test_disabled_admin_patch_trip_blocked(self, api, ctx):
        r = api.patch(
            f"{BASE_URL}/api/trips/{uuid.uuid4()}",
            json={"note": "x"},
            headers={"X-User-Id": ctx["ravi_id"]},
            timeout=30,
        )
        # 403 must fire from the dependency BEFORE the 404 (trip lookup).
        self._assert_disabled(r)

    def test_disabled_admin_delete_trip_blocked(self, api, ctx):
        r = api.delete(
            f"{BASE_URL}/api/trips/{uuid.uuid4()}",
            headers={"X-User-Id": ctx["ravi_id"]},
            timeout=30,
        )
        self._assert_disabled(r)

    @pytest.mark.parametrize(
        "resource,body",
        [
            ("payments",  {"customerId": "x", "date": "2026-01-01", "amount": 10}),
            ("expenses",  {"date": "2026-01-01", "amount": 10, "category": "x"}),
            ("customers", {"name": "TEST_Blocked"}),
            ("materials", {"name": "TEST_Blocked"}),
            ("vehicles",  {"number": "TEST_BLK"}),
            ("drivers",   {"name": "TEST_Blocked"}),
        ],
    )
    def test_disabled_admin_other_resources_blocked(self, api, ctx, resource, body):
        r = api.post(
            f"{BASE_URL}/api/{resource}",
            json=body,
            headers={"X-User-Id": ctx["ravi_id"]},
            timeout=30,
        )
        self._assert_disabled(r)

    def test_cascaded_supervisor_post_trip_blocked(self, api, ctx):
        r = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            headers={"X-User-Id": ctx["supervisor_id"]},
            timeout=30,
        )
        self._assert_disabled(r)


class TestLegacyAndIsolation:
    """Missing header must still work (backwards-compat) and other admins
    must not be affected while Ravi is disabled."""

    def test_missing_header_still_works(self, api, ctx):
        r = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            timeout=30,
        )
        assert r.status_code == 200, r.text
        tid = r.json().get("id")
        assert tid
        ctx["trip_ids_to_cleanup"].append(tid)

    def test_other_super_admin_still_works(self, api, ctx):
        r = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            headers={"X-User-Id": ctx["sandeep_id"]},
            timeout=30,
        )
        assert r.status_code == 200, f"Sandeep should still work while Ravi is disabled: {r.text}"
        tid = r.json().get("id")
        assert tid
        ctx["trip_ids_to_cleanup"].append(tid)


class TestReEnable:
    """Re-enabling Ravi cascades disabled=false and unblocks mutations."""

    def test_reenable_cascades_and_unblocks(self, api, ctx):
        # Snapshot trip count tied to Ravi's tenant before re-enable —
        # deleted rows are excluded by the list endpoint.
        trips_before = api.get(f"{BASE_URL}/api/trips", timeout=30).json()
        payments_before = api.get(f"{BASE_URL}/api/payments", timeout=30).json()
        expenses_before = api.get(f"{BASE_URL}/api/expenses", timeout=30).json()

        r = _patch_user(api, ctx["ravi_id"], {"disabled": False})
        assert r.status_code == 200, r.text
        assert r.json().get("disabled") is False

        users_after = _get_users(api)
        ravi_supers = [
            u for u in users_after
            if u.get("role") == "supervisor" and u.get("createdBy") == ctx["ravi_id"]
        ]
        for s in ravi_supers:
            assert not s.get("disabled"), (
                f"Supervisor {s.get('id')} should be re-enabled after admin re-enable"
            )

        # Ravi can POST again.
        r2 = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            headers={"X-User-Id": ctx["ravi_id"]},
            timeout=30,
        )
        assert r2.status_code == 200, r2.text
        tid = r2.json().get("id")
        ctx["trip_ids_to_cleanup"].append(tid)

        # Cascaded supervisor can also POST again.
        r3 = api.post(
            f"{BASE_URL}/api/trips",
            json=_sample_trip_body(ctx["customer_id"], ctx["material_id"]),
            headers={"X-User-Id": ctx["supervisor_id"]},
            timeout=30,
        )
        assert r3.status_code == 200, r3.text
        tid3 = r3.json().get("id")
        ctx["trip_ids_to_cleanup"].append(tid3)

        # Existing data preserved: count only DROPS aren't allowed — new
        # rows we added during this test are expected, so we check
        # nothing that existed before was silently deleted.
        trips_after = api.get(f"{BASE_URL}/api/trips", timeout=30).json()
        payments_after = api.get(f"{BASE_URL}/api/payments", timeout=30).json()
        expenses_after = api.get(f"{BASE_URL}/api/expenses", timeout=30).json()
        before_ids_trips = {t["id"] for t in trips_before}
        before_ids_pay = {t["id"] for t in payments_before}
        before_ids_exp = {t["id"] for t in expenses_before}
        after_ids_trips = {t["id"] for t in trips_after}
        after_ids_pay = {t["id"] for t in payments_after}
        after_ids_exp = {t["id"] for t in expenses_after}
        assert before_ids_trips.issubset(after_ids_trips), "Some pre-existing trips disappeared"
        assert before_ids_pay.issubset(after_ids_pay), "Some pre-existing payments disappeared"
        assert before_ids_exp.issubset(after_ids_exp), "Some pre-existing expenses disappeared"
