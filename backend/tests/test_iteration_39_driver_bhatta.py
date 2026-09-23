"""Iteration 39 — Driver Daily Bhatta backend regression.

Covers the new `driver_bhattas` collection:
  - CRUD: create (default status=pending), list, patch (mark paid / edit amount), delete (soft)
  - Idempotent create (client-supplied id replay must not duplicate)
  - Pydantic validation (missing driverId -> 422)
  - 404 on unknown id patch/delete
  - Delta sync (/api/sync?since=...) includes driver_bhattas rows
  - Full sync (/api/sync) includes the driver_bhattas key

Cleanup: every TEST_ row created here is soft-deleted at session end.
Uses a TEST_-prefixed driverId so shared driver accounts stay clean.
"""
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
TEST_DRIVER = f"TEST_bhattadrv_{uuid.uuid4().hex[:8]}"
_created_ids = []


@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    for bid in _created_ids:
        try:
            s.delete(f"{API}/driver_bhattas/{bid}", timeout=15)
        except Exception:
            pass


def _mk(client, date, amount, extra=None):
    payload = {"driverId": TEST_DRIVER, "date": date, "amount": amount, "note": "TEST_bhatta"}
    if extra:
        payload.update(extra)
    r = client.post(f"{API}/driver_bhattas", json=payload, timeout=15)
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:300]}"
    body = r.json()
    _created_ids.append(body["id"])
    return body


class TestBhattaCRUD:
    """Core CRUD + persistence for driver daily bhatta records."""

    def test_create_defaults_pending_and_persists(self, client):
        body = _mk(client, "2026-01-20", 200)
        assert body["status"] == "pending"
        assert body["driverId"] == TEST_DRIVER
        assert body["amount"] == 200
        assert body["paidAt"] is None
        assert "_id" not in body, "Mongo ObjectId leaked in response"
        # GET list to verify actual DB persistence
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        assert g.status_code == 200
        match = [b for b in g.json() if b["id"] == body["id"]]
        assert match, "created bhatta not found in GET list"
        assert match[0]["status"] == "pending"
        assert match[0]["amount"] == 200

    def test_create_second_date_separate_record(self, client):
        body = _mk(client, "2026-01-19", 250)
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        mine = [b for b in g.json() if b.get("driverId") == TEST_DRIVER]
        assert len(mine) >= 2, "each day must be a separate record"

    def test_mark_paid_flips_status_and_stamps_paidAt(self, client):
        body = _mk(client, "2026-01-18", 300)
        r = client.patch(
            f"{API}/driver_bhattas/{body['id']}",
            json={"status": "paid", "paidAt": datetime.now(timezone.utc).isoformat()},
            timeout=15,
        )
        assert r.status_code == 200, f"patch failed: {r.status_code} {r.text[:300]}"
        updated = r.json()
        assert updated["status"] == "paid"
        assert updated["paidAt"], "paidAt must be stamped"
        # GET to verify persistence
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        match = [b for b in g.json() if b["id"] == body["id"]]
        assert match and match[0]["status"] == "paid"

    def test_same_date_resave_updates_amount_no_duplicate(self, client):
        """Re-saving the same date must UPDATE the row, never duplicate."""
        body = _mk(client, "2026-01-17", 150)
        r = client.patch(
            f"{API}/driver_bhattas/{body['id']}", json={"amount": 175}, timeout=15
        )
        assert r.status_code == 200
        assert r.json()["amount"] == 175
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        same_date = [
            b for b in g.json()
            if b.get("driverId") == TEST_DRIVER and b.get("date") == "2026-01-17"
        ]
        assert len(same_date) == 1, "same-date re-save created a duplicate row"
        assert same_date[0]["amount"] == 175

    def test_idempotent_create_same_client_id(self, client):
        cid = f"TEST_bhatta_{uuid.uuid4().hex[:10]}"
        p = {"id": cid, "driverId": TEST_DRIVER, "date": "2026-01-16", "amount": 100}
        r1 = client.post(f"{API}/driver_bhattas", json=p, timeout=15)
        r2 = client.post(f"{API}/driver_bhattas", json=p, timeout=15)
        assert r1.status_code in (200, 201) and r2.status_code in (200, 201)
        assert r1.json()["id"] == r2.json()["id"] == cid
        _created_ids.append(cid)
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        rows = [b for b in g.json() if b["id"] == cid]
        assert len(rows) == 1, "replayed create duplicated the row"

    def test_validation_missing_driver_id_422(self, client):
        r = client.post(
            f"{API}/driver_bhattas", json={"date": "2026-01-15", "amount": 100}, timeout=15
        )
        assert r.status_code == 422, f"expected 422, got {r.status_code}"

    def test_patch_unknown_id_404(self, client):
        r = client.patch(
            f"{API}/driver_bhattas/TEST_nonexistent_{uuid.uuid4().hex[:6]}",
            json={"status": "paid"},
            timeout=15,
        )
        assert r.status_code == 404

    def test_delete_soft_removes_from_list(self, client):
        body = _mk(client, "2026-01-14", 99)
        d = client.delete(f"{API}/driver_bhattas/{body['id']}", timeout=15)
        assert d.status_code == 200
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        assert not [b for b in g.json() if b["id"] == body["id"]], (
            "deleted bhatta still visible in list (soft-delete should hide it)"
        )


class TestBhattaSync:
    """Sync registration — other devices must receive bhatta changes."""

    def test_delta_sync_includes_driver_bhattas(self, client):
        since = datetime.now(timezone.utc).isoformat()
        import time
        time.sleep(1)  # ensure updatedAt > since
        body = _mk(client, "2026-01-13", 111)
        r = client.get(f"{API}/sync", params={"since": since}, timeout=20)
        assert r.status_code == 200
        data = r.json()
        assert "driver_bhattas" in data, "driver_bhattas missing from /api/sync payload"
        assert any(b["id"] == body["id"] for b in data["driver_bhattas"]), (
            "newly created bhatta not returned by delta sync"
        )

    def test_full_sync_has_driver_bhattas_key(self, client):
        r = client.get(f"{API}/sync", timeout=30)
        assert r.status_code == 200
        assert "driver_bhattas" in r.json()
