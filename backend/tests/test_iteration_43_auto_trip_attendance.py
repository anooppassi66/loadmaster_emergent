"""Iteration 43 — Auto-Trip Attendance `source` field backend regression.

Covers:
  - Attendance model accepts & returns `source` ("auto_trip" | "manual")
  - Default source is "manual" when omitted (legacy/manual marking)
  - PATCH round-trips source auto_trip -> manual (AttendanceCard edits)
  - /api/sync includes attendances WITH the source field (multi-device sync)
  - Soft-delete of attendance propagates through /api/sync (deleted=true)

Cleanup: all TEST_ rows are soft-deleted at session teardown.
"""
import os
import uuid

import pytest
import requests


def _resolve_base_url() -> str:
    env = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if env:
        return env.rstrip("/")
    # Fall back to the frontend .env (protected variable, source of truth)
    env_path = "/app/frontend/.env"
    if os.path.exists(env_path):
        with open(env_path) as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().rstrip("/")
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not available")


BASE_URL = _resolve_base_url()
TEST_DRIVER = f"TEST_autodrv_{uuid.uuid4().hex[:8]}"
_created_ids = []


@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    for aid in list(_created_ids):
        try:
            s.delete(f"{BASE_URL}/api/attendances/{aid}", timeout=15)
        except Exception:
            pass


def _mk(client, status="present", date="2026-10-10", source=None):
    body = {
        "driverId": TEST_DRIVER,
        "date": date,
        "status": status,
        "note": "TEST_auto_trip_attendance",
    }
    if source is not None:
        body["source"] = source
    r = client.post(f"{BASE_URL}/api/attendances", json=body, timeout=15)
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:300]}"
    data = r.json()
    _created_ids.append(data["id"])
    return data


class TestAttendanceSourceField:
    """Attendance CRUD + sync must round-trip the `source` field."""

    def test_health(self, client):
        r = client.get(f"{BASE_URL}/api/health", timeout=15)
        assert r.status_code == 200 and r.json().get("status") == "ok"

    def test_create_with_auto_trip_source_persists(self, client):
        body = _mk(client, date="2026-10-11", source="auto_trip")
        assert body["source"] == "auto_trip"
        assert "_id" not in body, "Mongo ObjectId leaked in response"
        # GET list to verify DB persistence
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        match = [a for a in g.json() if a["id"] == body["id"]]
        assert match, "auto_trip row not found in GET list"
        assert match[0]["source"] == "auto_trip"
        assert match[0]["status"] == "present"

    def test_default_source_is_manual(self, client):
        body = _mk(client, date="2026-10-12")  # no source passed
        assert body.get("source") == "manual", f"expected default 'manual', got {body.get('source')!r}"

    def test_patch_source_auto_to_manual(self, client):
        """AttendanceCard edit converts auto row to manual (server must accept)."""
        body = _mk(client, date="2026-10-13", source="auto_trip")
        aid = body["id"]
        p = client.patch(
            f"{BASE_URL}/api/attendances/{aid}",
            json={"status": "half", "source": "manual"},
            timeout=15,
        )
        assert p.status_code == 200, f"patch failed: {p.status_code} {p.text[:200]}"
        assert p.json()["source"] == "manual"
        assert p.json()["status"] == "half"
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        match = [a for a in g.json() if a["id"] == aid]
        assert match and match[0]["source"] == "manual"

    def test_sync_includes_attendance_source(self, client):
        body = _mk(client, date="2026-10-14", source="auto_trip")
        s = client.get(f"{BASE_URL}/api/sync", timeout=30)
        assert s.status_code == 200
        data = s.json()
        assert "attendances" in data, "/api/sync missing attendances collection"
        match = [a for a in data["attendances"] if a["id"] == body["id"]]
        assert match, "auto_trip row missing from /api/sync attendances"
        assert match[0]["source"] == "auto_trip"
        assert match[0]["driverId"] == TEST_DRIVER

    def test_soft_delete_propagates_via_sync(self, client):
        """Trip cleanup deletes attendance -> other devices learn via sync tombstone."""
        body = _mk(client, date="2026-10-15", source="auto_trip")
        aid = body["id"]
        d = client.delete(f"{BASE_URL}/api/attendances/{aid}", timeout=15)
        assert d.status_code in (200, 204)
        # Hidden from normal list
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        assert not [a for a in g.json() if a["id"] == aid], "row still in list after delete"
        # Present in sync as a tombstone so offline devices drop it
        s = client.get(f"{BASE_URL}/api/sync", timeout=30)
        tomb = [a for a in s.json()["attendances"] if a["id"] == aid]
        assert tomb and tomb[0].get("deleted") is True, "soft-delete tombstone missing from /api/sync"
        _created_ids.remove(aid)

    def test_existing_legacy_rows_unaffected(self, client):
        """Regression: pre-existing rows (source=None legacy) still served fine."""
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        assert g.status_code == 200
        rows = g.json()
        assert len(rows) > 0
        assert all(a["status"] in ("present", "absent", "half") for a in rows)
