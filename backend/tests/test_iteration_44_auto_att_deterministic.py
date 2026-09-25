"""Iteration 44 — Auto-Trip Attendance follow-up fixes (deterministic id + IST day).

Covers the two follow-up fixes after iteration_43:
  1. Auto attendance ids are deterministic: `auto:{driverId}:{date}` — two
     offline devices pushing the same auto row must merge into ONE server row
     (server create is idempotent on client-supplied id, server.py:1351-1353).
  2. A re-pushed auto create must NOT overwrite a row that was manually
     edited in the meantime (source stays 'manual').
  3. Soft-delete tombstone for a deterministic id is NOT resurrected by a
     late create replay (offline outbox retry after another device deleted).
  4. /api/sync carries the deterministic row incl. source.

Cleanup: all TEST rows are soft-deleted at session teardown.
"""
import os
import uuid

import pytest
import requests


def _resolve_base_url() -> str:
    env = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if env:
        return env.rstrip("/")
    env_path = "/app/frontend/.env"
    if os.path.exists(env_path):
        with open(env_path) as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().rstrip("/")
    raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not available")


BASE_URL = _resolve_base_url()
RUN = uuid.uuid4().hex[:8]
TEST_DRIVER = f"TEST_detdrv_{RUN}"
DATE = "2026-11-05"
AUTO_ID = f"auto:{TEST_DRIVER}:{DATE}"  # exact client-side format (store.ts:570)
_track = []  # attendance ids to soft-delete at teardown


@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    for aid in list(_track):
        try:
            s.delete(f"{BASE_URL}/api/attendances/{aid}", timeout=15)
        except Exception:
            pass


def _list_att(client):
    r = client.get(f"{BASE_URL}/api/attendances", timeout=20)
    assert r.status_code == 200
    return r.json()


def _combo_rows(rows, driver=TEST_DRIVER, date=DATE):
    return [a for a in rows if a.get("driverId") == driver and a.get("date") == date]


class TestDeterministicAutoAttendance:
    """Deterministic id auto:{driverId}:{date} dedupe + manual protection."""

    def test_health(self, client):
        r = client.get(f"{BASE_URL}/api/health", timeout=15)
        assert r.status_code == 200 and r.json().get("status") == "ok"

    def test_device_a_push_creates_with_deterministic_id(self, client):
        """Device A (offline->online) pushes its locally-created auto row."""
        body = {
            "id": AUTO_ID,
            "driverId": TEST_DRIVER,
            "date": DATE,
            "status": "present",
            "note": "Auto from trip",
            "source": "auto_trip",
        }
        r = client.post(f"{BASE_URL}/api/attendances", json=body, timeout=15)
        assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:300]}"
        data = r.json()
        _track.append(AUTO_ID)
        assert data["id"] == AUTO_ID, "server must keep the client-supplied deterministic id"
        assert data["source"] == "auto_trip"
        assert "_id" not in data
        rows = _combo_rows(_list_att(client))
        assert len(rows) == 1 and rows[0]["id"] == AUTO_ID

    def test_device_b_push_same_id_no_duplicate(self, client):
        """Device B (also offline) pushes the SAME deterministic id — merge to one row."""
        body = {
            "id": AUTO_ID,
            "driverId": TEST_DRIVER,
            "date": DATE,
            "status": "present",
            "note": "Auto from trip",
            "source": "auto_trip",
            "createdAt": "2026-11-05T01:00:00.000Z",  # different local timestamp
        }
        r = client.post(f"{BASE_URL}/api/attendances", json=body, timeout=15)
        assert r.status_code in (200, 201)
        # Idempotent replay returns the existing row
        assert r.json()["id"] == AUTO_ID
        rows = _combo_rows(_list_att(client))
        assert len(rows) == 1, f"duplicate auto rows for same deterministic id: {len(rows)}"
        assert rows[0]["id"] == AUTO_ID

    def test_manual_edit_survives_late_auto_repush(self, client):
        """Row edited to manual; a late auto create replay must NOT flip it back."""
        p = client.patch(
            f"{BASE_URL}/api/attendances/{AUTO_ID}",
            json={"status": "half", "source": "manual"},
            timeout=15,
        )
        assert p.status_code == 200 and p.json()["source"] == "manual"
        # Device B replays its stale auto_trip create (it never saw the edit)
        r = client.post(
            f"{BASE_URL}/api/attendances",
            json={
                "id": AUTO_ID,
                "driverId": TEST_DRIVER,
                "date": DATE,
                "status": "present",
                "source": "auto_trip",
            },
            timeout=15,
        )
        assert r.status_code in (200, 201)
        rows = _combo_rows(_list_att(client))
        assert len(rows) == 1
        assert rows[0]["source"] == "manual", "late auto re-push overwrote manual edit"
        assert rows[0]["status"] == "half", "late auto re-push overwrote manual status"

    def test_sync_carries_deterministic_row(self, client):
        s = client.get(f"{BASE_URL}/api/sync", timeout=30)
        assert s.status_code == 200
        match = [a for a in s.json()["attendances"] if a["id"] == AUTO_ID]
        assert match, "deterministic row missing from /api/sync"
        assert match[0]["driverId"] == TEST_DRIVER
        assert match[0]["date"] == DATE
        assert match[0]["source"] == "manual"

    def test_stale_outbox_replay_does_not_resurrect(self, client):
        """Trip deleted on one device tombstones the row; a STALE create replay
        (createdAt older than the delete, i.e. an offline outbox retry of the
        ORIGINAL create) must NOT resurrect it."""
        d = client.delete(f"{BASE_URL}/api/attendances/{AUTO_ID}", timeout=15)
        assert d.status_code in (200, 204)
        assert _combo_rows(_list_att(client)) == [], "row still listed after delete"
        # tombstone visible via sync so other devices drop it
        s = client.get(f"{BASE_URL}/api/sync", timeout=30)
        tomb = [a for a in s.json()["attendances"] if a["id"] == AUTO_ID]
        assert tomb and tomb[0].get("deleted") is True, "tombstone missing from /api/sync"
        # stale replay: carries the ORIGINAL (pre-delete) createdAt
        r = client.post(
            f"{BASE_URL}/api/attendances",
            json={
                "id": AUTO_ID,
                "driverId": TEST_DRIVER,
                "date": DATE,
                "status": "present",
                "source": "auto_trip",
                "createdAt": "2026-11-05T00:00:00.000Z",  # before the delete
            },
            timeout=15,
        )
        assert r.status_code in (200, 201)
        assert _combo_rows(_list_att(client)) == [], "deleted auto row was resurrected by stale replay"

    def test_fresh_create_after_delete_resurrects(self, client):
        """REGRESSION (currently FAILING): a genuinely NEW auto row for the same
        deterministic id (new trip created AFTER the old one was deleted ->
        fresh createdAt) must be inserted/resurrected. Server _create matches
        the tombstone by id and swallows the new row — the driver's attendance
        silently never reaches the server."""
        import datetime
        fresh = datetime.datetime.utcnow().isoformat() + "Z"
        r = client.post(
            f"{BASE_URL}/api/attendances",
            json={
                "id": AUTO_ID,
                "driverId": TEST_DRIVER,
                "date": DATE,
                "status": "present",
                "source": "auto_trip",
                "createdAt": fresh,  # genuinely new record, created after delete
            },
            timeout=15,
        )
        assert r.status_code in (200, 201)
        rows = _combo_rows(_list_att(client))
        assert len(rows) == 1, (
            "BUG: fresh auto-row create swallowed by tombstone "
            "(server.py _create matches deleted rows by id)"
        )
        assert rows[0]["source"] == "auto_trip" and rows[0]["status"] == "present"

    def test_legacy_random_id_second_row_still_allowed(self, client):
        """Document behavior: dedupe is by deterministic id, NOT by
        (driverId,date) — a random-id row for the same combo still inserts.
        (Pre-fix clients / legacy rows.)"""
        body = {
            "driverId": TEST_DRIVER,
            "date": DATE,
            "status": "present",
            "source": "auto_trip",
            "note": "TEST_legacy_random_id",
        }
        r = client.post(f"{BASE_URL}/api/attendances", json=body, timeout=15)
        assert r.status_code in (200, 201)
        data = r.json()
        _track.append(data["id"])
        assert data["id"] != AUTO_ID
        rows = _combo_rows(_list_att(client))
        # random-id row must exist; the deterministic row may or may not be
        # alive depending on the tombstone-resurrect fix — don't count rows.
        assert any(a["id"] == data["id"] for a in rows)
