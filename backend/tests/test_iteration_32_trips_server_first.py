"""Iteration 32 — Server-first Trips fetch verification.

Bug context: Same admin logged in on 3 devices was seeing different sets of
Trips because the frontend was rendering from AsyncStorage cache. Fixed by
making Trips screen fetch from GET /api/trips as the source of truth on every
focus, filtered client-side by admin scope.

This backend-only test suite verifies:
1. GET /api/trips returns ALL trips regardless of adminId (no server-side
   filter) — the frontend is responsible for scoping.
2. POST /api/trips with a specific adminId (babu admin id) persists that
   adminId and it appears in subsequent GET /api/trips.
3. DELETE soft-deletes: /api/trips filters out `deleted:true`, but /api/sync
   still surfaces the tombstone (deleted:true) so other devices can drop it.
4. PATCH updates a field (status: draft -> published) reflect on next GET.
5. Cleanup — every TEST_-prefixed row is soft-deleted at teardown.
"""

import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")

# Prefer localhost — faster and matches env. Fall back to public URL.
LOCAL = "http://localhost:8001"
PUBLIC = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or LOCAL
).rstrip("/")
try:
    requests.get(f"{LOCAL}/api/health", timeout=2).raise_for_status()
    BASE_URL = LOCAL
except Exception:
    BASE_URL = PUBLIC

API = f"{BASE_URL}/api"

# Real "babu" admin id per review request
BABU_ADMIN_ID = "c621b6f4-3c95-498b-810e-3a37af558b9a"


@pytest.fixture(scope="module")
def http():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def seed(http):
    cust = {
        "id": f"TEST-cust-i32-{uuid.uuid4()}",
        "adminId": BABU_ADMIN_ID,
        "name": "TEST_i32 Customer",
    }
    r = http.post(f"{API}/customers", json=cust)
    assert r.status_code == 200, r.text
    mat = {
        "id": f"TEST-mat-i32-{uuid.uuid4()}",
        "adminId": BABU_ADMIN_ID,
        "name": "TEST_i32 Material",
        "unit": "ton",
    }
    r = http.post(f"{API}/materials", json=mat)
    assert r.status_code == 200, r.text
    created_trip_ids: list[str] = []
    yield {
        "customerId": cust["id"],
        "materialId": mat["id"],
        "created_trip_ids": created_trip_ids,
    }
    for tid in created_trip_ids:
        try:
            http.delete(f"{API}/trips/{tid}")
        except Exception:
            pass
    http.delete(f"{API}/customers/{cust['id']}")
    http.delete(f"{API}/materials/{mat['id']}")


def _payload(seed, admin_id=BABU_ADMIN_ID, status="published", dc="i32", tid=None):
    p = {
        "adminId": admin_id,
        "customerId": seed["customerId"],
        "materialId": seed["materialId"],
        "date": "2026-01-15",
        "quantity": 5,
        "rate": 200,
        "amount": 1000,
        "status": status,
        "dcNo": dc,
    }
    if tid:
        p["id"] = tid
    return p


# ---------- 1) /api/trips returns ALL trips, no server-side adminId filter ----------

class TestGetTripsNoServerScope:
    def test_get_trips_returns_multiple_admin_ids(self, http, seed):
        """The endpoint MUST return rows regardless of adminId. Frontend does
        the scoping via getMyAdminScope()."""
        # Seed two trips with DIFFERENT adminIds
        other_admin = f"OTHER-admin-{uuid.uuid4()}"
        p1 = _payload(seed, admin_id=BABU_ADMIN_ID, dc="i32-BABU")
        p2 = _payload(seed, admin_id=other_admin, dc="i32-OTHER")
        r1 = http.post(f"{API}/trips", json=p1)
        r2 = http.post(f"{API}/trips", json=p2)
        assert r1.status_code == 200 and r2.status_code == 200
        id1, id2 = r1.json()["id"], r2.json()["id"]
        seed["created_trip_ids"].extend([id1, id2])

        r = http.get(f"{API}/trips")
        assert r.status_code == 200, r.text
        rows = r.json()
        assert isinstance(rows, list)
        ids = {t["id"] for t in rows}
        assert id1 in ids, "trip with babu adminId missing from /api/trips"
        assert id2 in ids, "trip with OTHER adminId missing from /api/trips"

        # No mongo _id leaked
        for t in rows:
            assert "_id" not in t

        # Confirm distinct adminIds coexist (server-first proof)
        admin_ids = {t.get("adminId") for t in rows}
        assert BABU_ADMIN_ID in admin_ids
        assert other_admin in admin_ids


# ---------- 2) POST + GET verifies babu adminId is persisted ----------

class TestBabuAdminTripPersists:
    def test_create_trip_with_babu_admin_and_verify_get(self, http, seed):
        payload = _payload(seed, admin_id=BABU_ADMIN_ID, dc="i32-BABU-PERSIST")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["adminId"] == BABU_ADMIN_ID
        assert body["dcNo"] == "i32-BABU-PERSIST"
        assert body["amount"] == 1000
        tid = body["id"]
        seed["created_trip_ids"].append(tid)

        # GET verifies persistence with correct adminId
        r = http.get(f"{API}/trips")
        assert r.status_code == 200
        found = next((t for t in r.json() if t["id"] == tid), None)
        assert found is not None, "created trip missing from /api/trips"
        assert found["adminId"] == BABU_ADMIN_ID
        assert found["customerId"] == seed["customerId"]
        assert found["materialId"] == seed["materialId"]
        assert found["status"] == "published"


# ---------- 3) Tombstone: DELETE filters /api/trips, /api/sync surfaces it ----------

class TestDeleteTombstone:
    def test_delete_trip_tombstone_via_sync(self, http, seed):
        payload = _payload(seed, admin_id=BABU_ADMIN_ID, dc="i32-DEL")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        seed["created_trip_ids"].append(tid)

        baseline = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()

        r = http.delete(f"{API}/trips/{tid}")
        assert r.status_code == 200, r.text
        assert r.json() == {"ok": True}

        # /api/trips must filter it out
        r = http.get(f"{API}/trips")
        assert r.status_code == 200
        assert tid not in {t["id"] for t in r.json()}, (
            "deleted trip still visible in /api/trips (filter broken)"
        )

        # /api/sync must still surface the tombstone with deleted:true
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        tombstones = [t for t in r.json()["trips"] if t["id"] == tid]
        assert len(tombstones) == 1, "tombstone missing from /api/sync delta"
        assert tombstones[0].get("deleted") is True
        assert tombstones[0]["id"] == tid


# ---------- 4) PATCH: status draft -> published reflects on next GET ----------

class TestPatchStatusDraftToPublished:
    def test_patch_status_draft_to_published(self, http, seed):
        payload = _payload(seed, admin_id=BABU_ADMIN_ID, status="draft", dc="i32-PATCH")
        r = http.post(f"{API}/trips", json=payload)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        seed["created_trip_ids"].append(tid)
        assert r.json()["status"] == "draft"

        # Snapshot pre-patch updatedAt
        r = http.get(f"{API}/trips")
        before = next(t for t in r.json() if t["id"] == tid)
        before_ts = before["updatedAt"]

        # PATCH status -> published
        r = http.patch(f"{API}/trips/{tid}", json={"status": "published"})
        assert r.status_code == 200, r.text
        patched = r.json()
        assert patched["status"] == "published"
        assert patched["adminId"] == BABU_ADMIN_ID  # unchanged
        assert patched["updatedAt"] > before_ts  # bumped

        # Verify via subsequent GET /api/trips
        r = http.get(f"{API}/trips")
        after = next((t for t in r.json() if t["id"] == tid), None)
        assert after is not None
        assert after["status"] == "published"


# ---------- 5) Cleanup ----------

def test_module_cleanup(http, seed):
    for tid in seed["created_trip_ids"]:
        http.delete(f"{API}/trips/{tid}")
    r = http.get(f"{API}/trips")
    live_ids = {t["id"] for t in r.json()}
    for tid in seed["created_trip_ids"]:
        assert tid not in live_ids, f"trip {tid} not cleaned up"
