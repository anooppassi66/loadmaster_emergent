"""Iteration 38 — Half-Day Attendance feature backend regression.

Covers:
  - Attendance model accepts status='half' via CRUD endpoints (create/get/patch/delete)
  - /api/sync returns attendance rows with 'half' status intact (offline resync)
  - Full status cycle persistence: present -> half -> absent -> delete

Cleanup: all TEST_ rows are deleted at the end of the session.
"""
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
TEST_DRIVER = f"TEST_halfdrv_{uuid.uuid4().hex[:8]}"
_created_ids = []


@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    # teardown: remove every attendance row we created
    for aid in _created_ids:
        try:
            s.delete(f"{BASE_URL}/api/attendances/{aid}", timeout=15)
        except Exception:
            pass


def _mk(client, status, date="2026-09-10"):
    r = client.post(f"{BASE_URL}/api/attendances", json={
        "driverId": TEST_DRIVER, "date": date, "status": status, "note": "TEST_halfday",
    }, timeout=15)
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:200]}"
    body = r.json()
    _created_ids.append(body["id"])
    return body


class TestHalfDayAttendanceCRUD:
    """Attendance CRUD endpoints must round-trip the 'half' status."""

    def test_create_half_status_persists(self, client):
        body = _mk(client, "half")
        assert body["status"] == "half"
        assert body["driverId"] == TEST_DRIVER
        assert "_id" not in body, "Mongo ObjectId leaked in response"
        # GET list to verify persistence in DB
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        assert g.status_code == 200
        match = [a for a in g.json() if a["id"] == body["id"]]
        assert match, "created half-day row not found in GET list"
        assert match[0]["status"] == "half"

    def test_cycle_present_half_absent_patch(self, client):
        body = _mk(client, "present", date="2026-09-11")
        aid = body["id"]
        for nxt in ("half", "absent"):
            p = client.patch(f"{BASE_URL}/api/attendances/{aid}", json={"status": nxt}, timeout=15)
            assert p.status_code == 200, f"patch to {nxt} failed: {p.status_code}"
            assert p.json()["status"] == nxt
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        match = [a for a in g.json() if a["id"] == aid]
        assert match and match[0]["status"] == "absent"

    def test_sync_carries_half_status(self, client):
        body = _mk(client, "half", date="2026-09-12")
        s = client.get(f"{BASE_URL}/api/sync", timeout=20)
        assert s.status_code == 200
        data = s.json()
        att = data.get("attendances") or []
        match = [a for a in att if a["id"] == body["id"]]
        assert match, "half-day row missing from /api/sync attendances"
        assert match[0]["status"] == "half"
        assert match[0]["driverId"] == TEST_DRIVER

    def test_delete_attendance_row(self, client):
        body = _mk(client, "half", date="2026-09-13")
        aid = body["id"]
        d = client.delete(f"{BASE_URL}/api/attendances/{aid}", timeout=15)
        assert d.status_code in (200, 204), f"delete failed: {d.status_code}"
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        assert not [a for a in g.json() if a["id"] == aid], "row still present after delete"
        _created_ids.remove(aid)

    def test_existing_present_absent_unaffected(self, client):
        """Regression: original present/absent rows (Kittu) still served correctly."""
        g = client.get(f"{BASE_URL}/api/attendances", timeout=15)
        assert g.status_code == 200
        kittu = [a for a in g.json() if a.get("driverId") == "mtr2cp48-fd1q9fb"]
        assert kittu, "Kittu seed attendance missing"
        assert all(a["status"] in ("present", "absent", "half") for a in kittu)
