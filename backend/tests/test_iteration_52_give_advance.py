"""
Iteration 52 — Redesigned 'Give Advance' popup modal.

Backend scope: verify that the Expense and SupervisorLedger models
accept + persist the new `givenBy` / `txnRef` fields (used by the
redesigned Give Advance popup) via the generic CRUD endpoints the
offline-first frontend syncs through:
  - POST /api/supervisor_ledger  (supervisor advances)
  - POST /api/expenses           (driver advances, category "Driver Advance")
  - GET  /api/<entity>           (persistence verification)
  - DELETE /api/<entity>/{id}    (cleanup)
"""
import os
import uuid

import pytest
import requests


def _load_base_url() -> str:
    # Prefer explicit env, fall back to frontend/.env (EXPO_PUBLIC_BACKEND_URL)
    url = os.environ.get("EXPO_BACKEND_URL") or os.environ.get(
        "EXPO_PUBLIC_BACKEND_URL"
    )
    if not url:
        env_path = "/app/frontend/.env"
        if os.path.exists(env_path):
            with open(env_path) as f:
                for line in f:
                    line = line.strip()
                    if line.startswith("EXPO_PUBLIC_BACKEND_URL=") or line.startswith(
                        "EXPO_BACKEND_URL="
                    ):
                        url = line.split("=", 1)[1].strip().strip('"')
                        break
    if not url:
        pytest.skip("EXPO_BACKEND_URL / EXPO_PUBLIC_BACKEND_URL not configured")
    return url.rstrip("/")


BASE_URL = _load_base_url()
ADMIN_PHONE = "9666505054"  # Ravi / Ravindar
ADMIN_PIN = "9666"


@pytest.fixture(scope="module")
def api_client():
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


@pytest.fixture(scope="module")
def admin(api_client):
    """Sign in as admin Ravi and return the user object + auth header."""
    r = api_client.post(
        f"{BASE_URL}/api/signin", json={"phone": ADMIN_PHONE, "pin": ADMIN_PIN}
    )
    assert r.status_code == 200, f"signin failed: {r.status_code} {r.text[:300]}"
    data = r.json()
    user = data.get("user") if isinstance(data, dict) and "user" in data else data
    assert user and user.get("id"), f"no user in signin response: {str(data)[:300]}"
    return user


@pytest.fixture(scope="module")
def auth_headers(admin):
    return {"X-User-Id": admin["id"]}


class TestHealth:
    """Basic backend availability."""

    def test_health(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/health")
        assert r.status_code == 200
        assert r.json().get("status") == "ok"


class TestSupervisorLedgerAdvance:
    """Supervisor advance rows must round-trip givenBy / txnRef."""

    created_id = None

    def test_create_advance_with_givenby_txnref(
        self, api_client, admin, auth_headers
    ):
        payload = {
            "id": f"TEST-{uuid.uuid4()}",
            "adminId": admin["id"],
            "supervisorId": "TEST-supervisor",
            "type": "advance",
            "amount": 100,
            "date": "2026-01-30",
            "note": "TEST_backend advance",
            "paymentMethod": "PhonePe",
            "givenBy": "Test Giver",
            "txnRef": "TESTUPI123-BE",
            "createdByUserId": admin["id"],
        }
        r = api_client.post(
            f"{BASE_URL}/api/supervisor_ledger", json=payload, headers=auth_headers
        )
        assert r.status_code == 200, f"create failed: {r.status_code} {r.text[:300]}"
        data = r.json()
        assert "_id" not in data, "Mongo _id leaked in response"
        assert data["givenBy"] == "Test Giver"
        assert data["txnRef"] == "TESTUPI123-BE"
        # KNOWN GAP (reported to main agent): SupervisorLedger model has no
        # `paymentMethod`/`receivedBy` fields, so they are silently dropped
        # on sync even though the frontend store writes them.
        if "paymentMethod" not in data:
            print(
                "BACKEND GAP: supervisor_ledger dropped paymentMethod "
                f"(sent 'PhonePe') — not in SupervisorLedger model"
            )
        TestSupervisorLedgerAdvance.created_id = data["id"]

    def test_persistence_via_get(self, api_client):
        assert TestSupervisorLedgerAdvance.created_id, "create test did not run"
        r = api_client.get(f"{BASE_URL}/api/supervisor_ledger")
        assert r.status_code == 200
        rows = [x for x in r.json() if x.get("id") == TestSupervisorLedgerAdvance.created_id]
        assert len(rows) == 1, "created ledger row not found via GET"
        row = rows[0]
        assert row["givenBy"] == "Test Giver"
        assert row["txnRef"] == "TESTUPI123-BE"
        assert row["amount"] == 100
        assert row["note"] == "TEST_backend advance"

    def test_validation_missing_required_field(self, api_client, auth_headers):
        # Missing supervisorId (required, no default) must be a 422, not 500.
        r = api_client.post(
            f"{BASE_URL}/api/supervisor_ledger",
            json={"type": "advance", "amount": 5, "date": "2026-01-30"},
            headers=auth_headers,
        )
        assert r.status_code == 422, f"expected 422, got {r.status_code}"

    def test_cleanup(self, api_client, auth_headers):
        cid = TestSupervisorLedgerAdvance.created_id
        assert cid, "nothing to clean"
        r = api_client.delete(
            f"{BASE_URL}/api/supervisor_ledger/{cid}", headers=auth_headers
        )
        assert r.status_code == 200
        # Soft-deleted: must disappear from the list endpoint.
        rows = api_client.get(f"{BASE_URL}/api/supervisor_ledger").json()
        assert all(x.get("id") != cid for x in rows), "row still listed after delete"


class TestDriverAdvanceExpense:
    """Driver advances are stored as expenses (category 'Driver Advance')
    and must also round-trip givenBy / txnRef."""

    created_id = None

    def test_create_driver_advance_with_givenby_txnref(
        self, api_client, admin, auth_headers
    ):
        payload = {
            "id": f"TEST-{uuid.uuid4()}",
            "adminId": admin["id"],
            "date": "2026-01-30",
            "category": "Driver Advance",
            "amount": 50,
            "note": "TEST_driver advance",
            "driverId": "TEST-driver",
            "paymentMethod": "Cash",
            "paymentSource": "advance",
            "givenBy": "Test Giver",
            "txnRef": "TESTCASH-BE",
            "createdByUserId": admin["id"],
        }
        r = api_client.post(
            f"{BASE_URL}/api/expenses", json=payload, headers=auth_headers
        )
        assert r.status_code == 200, f"create failed: {r.status_code} {r.text[:300]}"
        data = r.json()
        assert "_id" not in data
        assert data["givenBy"] == "Test Giver"
        assert data["txnRef"] == "TESTCASH-BE"
        assert data["category"] == "Driver Advance"
        TestDriverAdvanceExpense.created_id = data["id"]

    def test_persistence_via_get(self, api_client):
        assert TestDriverAdvanceExpense.created_id, "create test did not run"
        r = api_client.get(f"{BASE_URL}/api/expenses")
        assert r.status_code == 200
        rows = [x for x in r.json() if x.get("id") == TestDriverAdvanceExpense.created_id]
        assert len(rows) == 1, "created expense row not found via GET"
        row = rows[0]
        assert row["givenBy"] == "Test Giver"
        assert row["txnRef"] == "TESTCASH-BE"
        assert row["amount"] == 50

    def test_cleanup(self, api_client, auth_headers):
        cid = TestDriverAdvanceExpense.created_id
        assert cid, "nothing to clean"
        r = api_client.delete(f"{BASE_URL}/api/expenses/{cid}", headers=auth_headers)
        assert r.status_code == 200
        rows = api_client.get(f"{BASE_URL}/api/expenses").json()
        assert all(x.get("id") != cid for x in rows), "row still listed after delete"
