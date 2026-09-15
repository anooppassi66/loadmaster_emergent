"""Iteration 31 — Multi-device Trip sync verification.

Backend-only per review request. Verifies that /api/sync returns the FULL
canonical dataset (users, customers, trips including drafts, payments, etc.)
so the newly-added fullResync() in the frontend delivers identical state to
every device. Also verifies delta sync, PATCH updatedAt bump, DELETE
tombstone propagation, and POST idempotency for a client-supplied id.

Endpoints under test (per review request):
- GET    /api/sync (no since) — full set on every login/focus
- GET    /api/sync?since=<ts> — delta, includes tombstones
- POST   /api/trips — create (draft + published)
- PATCH  /api/trips/{id} — updatedAt bump
- DELETE /api/trips/{id} — soft delete tombstone
- POST   /api/trips with fixed id twice — idempotency (no duplicates)
"""

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or "http://localhost:8001"
).rstrip("/")
# Prefer localhost per review request to keep tests fast/deterministic; fall
# back to the public URL if localhost isn't reachable from the runner.
LOCAL = "http://localhost:8001"
try:
    requests.get(f"{LOCAL}/api/health", timeout=2).raise_for_status()
    BASE_URL = LOCAL
except Exception:
    pass

API = f"{BASE_URL}/api"


# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def http():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def seed(http):
    cust = {"id": f"TEST-cust-i31-{uuid.uuid4()}", "name": "TEST_i31 Customer"}
    r = http.post(f"{API}/customers", json=cust)
    assert r.status_code == 200, r.text
    mat = {"id": f"TEST-mat-i31-{uuid.uuid4()}", "name": "TEST_i31 Material", "unit": "ton"}
    r = http.post(f"{API}/materials", json=mat)
    assert r.status_code == 200, r.text
    created_trip_ids: list[str] = []
    yield {
        "customerId": cust["id"],
        "materialId": mat["id"],
        "created_trip_ids": created_trip_ids,
    }
    # Cleanup — soft delete everything we created
    for tid in created_trip_ids:
        try:
            http.delete(f"{API}/trips/{tid}")
        except Exception:
            pass
    http.delete(f"{API}/customers/{cust['id']}")
    http.delete(f"{API}/materials/{mat['id']}")


def _trip_payload(seed, status="published", dc="TEST_i31", tid=None):
    p = {
        "customerId": seed["customerId"],
        "materialId": seed["materialId"],
        "date": "2026-01-15",
        "quantity": 10,
        "rate": 500,
        "amount": 5000,
        "status": status,
        "dcNo": dc,
    }
    if tid:
        p["id"] = tid
    return p


# ---------- 1) GET /api/sync (no since) returns FULL dataset ----------

class TestFullSyncShape:
    def test_full_sync_returns_all_collections(self, http):
        r = http.get(f"{API}/sync")
        assert r.status_code == 200, r.text
        body = r.json()
        expected_keys = [
            "serverTime", "users", "customers", "materials", "vehicles",
            "drivers", "trips", "payments", "expenses", "attendances",
            "quotes", "purchase_bills", "supervisor_ledger",
        ]
        for k in expected_keys:
            assert k in body, f"/api/sync missing '{k}' (need for fullResync)"
        # Each collection must be a list
        for k in expected_keys:
            if k == "serverTime":
                continue
            assert isinstance(body[k], list), f"{k} should be a list"
        # No mongo _id leaked
        for k in expected_keys:
            if k == "serverTime":
                continue
            for row in body[k]:
                assert "_id" not in row, f"_id leaked in {k}: {row}"


# ---------- 2) 3-device scenario: A/B/C see identical set on full pull ----------

class TestThreeDeviceScenario:
    def test_three_devices_receive_same_trip_set(self, http, seed):
        # Baseline for Device 2's delta pull
        older_ts = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        # Create trips A (published), B (draft), C (published)
        payload_a = _trip_payload(seed, status="published", dc="i31-A")
        payload_b = _trip_payload(seed, status="draft", dc="i31-B")
        payload_c = _trip_payload(seed, status="published", dc="i31-C")

        ra = http.post(f"{API}/trips", json=payload_a)
        rb = http.post(f"{API}/trips", json=payload_b)
        rc = http.post(f"{API}/trips", json=payload_c)
        for r in (ra, rb, rc):
            assert r.status_code == 200, r.text
        ids = {ra.json()["id"], rb.json()["id"], rc.json()["id"]}
        seed["created_trip_ids"].extend(list(ids))

        # Device 1 — full pull
        r1 = http.get(f"{API}/sync")
        assert r1.status_code == 200
        d1_ids = {t["id"] for t in r1.json()["trips"]}
        assert ids.issubset(d1_ids), f"Device1 missing trips: {ids - d1_ids}"

        # Device 2 — delta pull since older_ts
        r2 = http.get(f"{API}/sync", params={"since": older_ts})
        assert r2.status_code == 200
        d2_ids = {t["id"] for t in r2.json()["trips"]}
        assert ids.issubset(d2_ids), f"Device2 delta missing: {ids - d2_ids}"

        # Device 3 — full pull, must match Device 1's set of our trips
        r3 = http.get(f"{API}/sync")
        assert r3.status_code == 200
        d3_ids = {t["id"] for t in r3.json()["trips"]}
        assert d3_ids.intersection(ids) == d1_ids.intersection(ids)

        # Also verify draft B carries status='draft' on all devices
        for body in (r1.json(), r2.json(), r3.json()):
            b_row = next(t for t in body["trips"] if t["id"] == rb.json()["id"])
            assert b_row["status"] == "draft"

        # Save Trip A / B ids for later tests via seed fixture (xdist-safe)
        seed["trip_a"] = ra.json()["id"]
        seed["trip_b"] = rb.json()["id"]


# ---------- 3) PATCH bumps updatedAt and delta reflects update ----------

class TestPatchUpdatedAtBumps:
    def test_patch_bumps_updated_at(self, http, seed):
        # Create own trip so xdist scheduling can run this in isolation
        payload = _trip_payload(seed, status="draft", dc="i31-PATCH")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        seed["created_trip_ids"].append(tid)
        # capture updatedAt before
        r = http.get(f"{API}/sync")
        before_row = next(t for t in r.json()["trips"] if t["id"] == tid)
        before_ts = before_row["updatedAt"]

        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        r = http.patch(f"{API}/trips/{tid}", json={"amount": 9999})
        assert r.status_code == 200, r.text
        assert r.json()["amount"] == 9999
        assert r.json()["updatedAt"] > before_ts

        # delta since baseline must include the trip
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1
        assert rows[0]["amount"] == 9999


# ---------- 4) DELETE returns tombstone via /api/sync ----------

class TestDeleteTombstone:
    def test_delete_trip_b_returns_tombstone(self, http, seed):
        # Create own trip so xdist can run independently
        payload = _trip_payload(seed, status="draft", dc="i31-DEL")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        seed["created_trip_ids"].append(tid)
        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
        time.sleep(1.1)

        r = http.delete(f"{API}/trips/{tid}")
        assert r.status_code == 200, r.text
        assert r.json() == {"ok": True}

        # /api/trips filters deleted
        r = http.get(f"{API}/trips")
        assert r.status_code == 200
        assert tid not in [t["id"] for t in r.json()]

        # /api/sync delta must surface tombstone with same id
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        rows = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(rows) == 1, "tombstone missing"
        assert rows[0].get("deleted") is True
        assert rows[0]["id"] == tid


# ---------- 5) Idempotent POST /api/trips ----------

class TestIdempotentPost:
    def test_double_create_same_id_no_duplicate(self, http, seed):
        fixed_id = f"multidev-test-1-{uuid.uuid4().hex[:8]}"
        payload = _trip_payload(seed, status="draft", dc="i31-IDEMP", tid=fixed_id)

        r1 = http.post(f"{API}/trips", json=payload)
        assert r1.status_code == 200, r1.text
        assert r1.json()["id"] == fixed_id
        seed["created_trip_ids"].append(fixed_id)

        # Second call with the SAME id must not create a duplicate
        r2 = http.post(f"{API}/trips", json=payload)
        assert r2.status_code == 200, r2.text
        assert r2.json()["id"] == fixed_id

        # Verify count in DB is exactly 1 by pulling /api/sync and filtering
        r = http.get(f"{API}/sync")
        matching = [t for t in r.json()["trips"] if t["id"] == fixed_id]
        assert len(matching) == 1, f"Expected 1 trip with id={fixed_id}, got {len(matching)}"


# ---------- Cleanup sanity ----------

def test_module_cleanup(http, seed):
    # Soft-delete every trip we created; verify they don't appear in /api/trips
    for tid in seed["created_trip_ids"]:
        http.delete(f"{API}/trips/{tid}")
    r = http.get(f"{API}/trips")
    live_ids = {t["id"] for t in r.json()}
    for tid in seed["created_trip_ids"]:
        assert tid not in live_ids, f"trip {tid} still live after delete"
