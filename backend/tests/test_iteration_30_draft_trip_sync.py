"""Iteration 30 — Draft Trip sync between devices (Admin + Supervisor).

Backend-only verification per P0 requirement: New Draft Trips must sync
perfectly between two devices with the backend as single source of truth.

Endpoints under test:
- POST   /api/trips        (create with status='draft')
- GET    /api/sync         (delta poll, with/without `since`)
- PATCH  /api/trips/{id}   (edit draft, updatedAt bumps)
- DELETE /api/trips/{id}   (soft delete → tombstone via /api/sync)
- Regression: same lifecycle for status='published'
"""

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from dotenv import load_dotenv

# Load /app/frontend/.env so EXPO_PUBLIC_BACKEND_URL is available.
load_dotenv("/app/frontend/.env")

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or ""
).rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL missing from /app/frontend/.env"

API = f"{BASE_URL}/api"


# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def http():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def seed(http):
    """Ensure at least one customer + material exist so we can build a Trip."""
    # customer
    cust_payload = {
        "id": f"TEST-cust-{uuid.uuid4()}",
        "name": "TEST Sync Customer",
        "phone": "",
    }
    r = http.post(f"{API}/customers", json=cust_payload)
    assert r.status_code == 200, r.text
    customer = r.json()

    # material
    mat_payload = {
        "id": f"TEST-mat-{uuid.uuid4()}",
        "name": "TEST Sync Material",
        "unit": "ton",
    }
    r = http.post(f"{API}/materials", json=mat_payload)
    assert r.status_code == 200, r.text
    material = r.json()

    yield {"customerId": customer["id"], "materialId": material["id"]}

    # Cleanup — soft delete
    http.delete(f"{API}/customers/{customer['id']}")
    http.delete(f"{API}/materials/{material['id']}")


def _new_trip_payload(seed, status="draft"):
    return {
        "customerId": seed["customerId"],
        "materialId": seed["materialId"],
        "date": "2026-01-15",
        "quantity": 10,
        "rate": 500,
        "amount": 5000,
        "status": status,
        "dcNo": "TEST-DC-1",
    }


# ---------- P0: Draft Trip lifecycle & sync ----------

class TestDraftTripCreateAndSync:
    """POST /api/trips (draft) + GET /api/sync no `since`."""

    def test_create_draft_returns_trip(self, http, seed):
        payload = _new_trip_payload(seed, status="draft")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "draft"
        assert body["customerId"] == seed["customerId"]
        assert body["materialId"] == seed["materialId"]
        assert body["quantity"] == 10
        assert body["rate"] == 500
        assert body["amount"] == 5000
        assert "id" in body and body["id"]
        assert "createdAt" in body and "updatedAt" in body
        assert "_id" not in body  # Mongo _id must be stripped
        # stash for later
        pytest.trip_id_full_sync = body["id"]
        pytest.trip_created_at = body["createdAt"]

    def test_full_sync_returns_draft(self, http):
        """GET /api/sync (no since) must include the freshly created draft."""
        r = http.get(f"{API}/sync")
        assert r.status_code == 200, r.text
        body = r.json()
        assert "trips" in body and isinstance(body["trips"], list)
        assert "serverTime" in body
        ids = [t["id"] for t in body["trips"]]
        assert pytest.trip_id_full_sync in ids
        row = next(t for t in body["trips"] if t["id"] == pytest.trip_id_full_sync)
        assert row["status"] == "draft"
        assert row.get("deleted") is not True  # not tombstoned yet
        assert "_id" not in row


class TestDeltaSync:
    """GET /api/sync?since=... must return the created draft as part of the delta."""

    def test_delta_returns_new_draft(self, http, seed):
        # baseline timestamp BEFORE creating a second draft
        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        payload = _new_trip_payload(seed, status="draft")
        payload["dcNo"] = "TEST-DC-DELTA"
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        pytest.trip_id_delta = tid

        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        body = r.json()
        ids = [t["id"] for t in body["trips"]]
        assert tid in ids, f"delta since={baseline} missing new draft {tid}"

    def test_delta_far_future_returns_nothing(self, http):
        far_future = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
        r = http.get(f"{API}/sync", params={"since": far_future})
        assert r.status_code == 200
        assert r.json()["trips"] == []


class TestPatchDraftPropagates:
    """PATCH /api/trips/{id} must bump updatedAt and surface via /api/sync."""

    def test_patch_updates_and_delta_sees_it(self, http):
        tid = pytest.trip_id_full_sync
        # capture updatedAt before
        r = http.get(f"{API}/trips")
        assert r.status_code == 200
        before = next(t for t in r.json() if t["id"] == tid)
        before_ts = before["updatedAt"]

        # baseline JUST before patch
        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        r = http.patch(f"{API}/trips/{tid}", json={"quantity": 42, "amount": 21000})
        assert r.status_code == 200, r.text
        patched = r.json()
        assert patched["quantity"] == 42
        assert patched["amount"] == 21000
        assert patched["status"] == "draft"
        assert patched["updatedAt"] > before_ts, (patched["updatedAt"], before_ts)
        assert "_id" not in patched

        # delta since baseline must include this trip
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        ids = [t["id"] for t in r.json()["trips"]]
        assert tid in ids
        row = next(t for t in r.json()["trips"] if t["id"] == tid)
        assert row["quantity"] == 42


class TestDeleteTombstonePropagates:
    """DELETE /api/trips/{id} must soft-delete and expose tombstone via /api/sync."""

    def test_delete_soft_and_tombstone_in_sync(self, http):
        tid = pytest.trip_id_delta
        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        r = http.delete(f"{API}/trips/{tid}")
        assert r.status_code == 200, r.text
        assert r.json() == {"ok": True}

        # /api/trips list filters deleted; row should NOT appear there
        r = http.get(f"{API}/trips")
        assert r.status_code == 200
        assert tid not in [t["id"] for t in r.json()]

        # But /api/sync delta MUST return the tombstone so other devices
        # can remove the row from their local cache.
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1, f"tombstone missing from /api/sync delta for {tid}"
        tomb = rows[0]
        assert tomb.get("deleted") is True, tomb


class TestTwoDeviceScenario:
    """Simulate Device A creating a draft → Device B receives it via /api/sync."""

    def test_device_b_receives_device_a_draft(self, http, seed):
        # Device B remembers when it last synced
        device_b_since = datetime.now(timezone.utc).isoformat()
        time.sleep(1.1)

        # Device A creates
        payload = _new_trip_payload(seed, status="draft")
        payload["dcNo"] = "DEVICE-A-DRAFT"
        # A carries X-User-Id like the frontend outbox
        r = http.post(
            f"{API}/trips",
            json=payload,
            headers={"X-User-Id": "device-a-user"},
        )
        assert r.status_code == 200, r.text
        tid = r.json()["id"]

        # Device B polls
        r = http.get(f"{API}/sync", params={"since": device_b_since})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1
        assert rows[0]["dcNo"] == "DEVICE-A-DRAFT"
        assert rows[0]["status"] == "draft"

        # Cleanup — Device A deletes; Device B still sees the tombstone
        del_baseline = datetime.now(timezone.utc).isoformat()
        time.sleep(1.1)
        r = http.delete(f"{API}/trips/{tid}")
        assert r.status_code == 200
        r = http.get(f"{API}/sync", params={"since": del_baseline})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1
        assert rows[0].get("deleted") is True


# ---------- Regression: Published trip lifecycle still works ----------

class TestPublishedTripRegression:
    def test_published_full_lifecycle(self, http, seed):
        payload = _new_trip_payload(seed, status="published")
        payload["dcNo"] = "REG-PUBLISHED"
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200
        tid = r.json()["id"]
        assert r.json()["status"] == "published"

        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        # patch
        r = http.patch(f"{API}/trips/{tid}", json={"amount": 12345})
        assert r.status_code == 200
        assert r.json()["amount"] == 12345

        # /api/sync delta sees the update
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        assert tid in [t["id"] for t in r.json()["trips"]]

        # delete → tombstone
        del_baseline = datetime.now(timezone.utc).isoformat()
        time.sleep(1.1)
        r = http.delete(f"{API}/trips/{tid}")
        assert r.status_code == 200
        r = http.get(f"{API}/sync", params={"since": del_baseline})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1 and rows[0].get("deleted") is True


# ---------- Cleanup ----------

def test_final_cleanup(http):
    """Soft-delete the main tracked draft so DB stays clean."""
    tid = getattr(pytest, "trip_id_full_sync", None)
    if tid:
        http.delete(f"{API}/trips/{tid}")
