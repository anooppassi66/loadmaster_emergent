"""Iteration 41 — Load-wise Driver Bhatta backend tests.

Requirement: Bhatta is calculated LOAD/TRIP-wise, not one fixed amount/day.
  - DriverBhatta model accepts & returns tripId/tripLabel (round-trip)
  - Multiple loads same driver+same date persist as SEPARATE rows (no merge)
  - Row-level clear (PATCH paid) flips one load only, sibling loads untouched
  - Day-level clear: mark all that date's pending entries paid, history kept
  - /api/sync (delta + full) carries driver_bhattas incl. tripId/tripLabel
  - Regression: trips + purchase_bills (DD-MM-YYYY invoiceDate) still fine

Cleanup: all TEST_ rows soft-deleted at session end.
"""
import os
import time
import uuid
from datetime import datetime, timezone

import pytest
import requests


def _backend_url() -> str:
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if not url:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    url = line.strip().split("=", 1)[1]
                    break
    if not url:
        raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not configured")
    return url.rstrip("/")


BASE_URL = _backend_url()
API = f"{BASE_URL}/api"
TEST_DRIVER = f"TEST_lwdrv_{uuid.uuid4().hex[:8]}"
DAY = "2026-01-26"
_b_created = []
_pb_created = []


@pytest.fixture(scope="session")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    for bid in _b_created:
        try:
            s.delete(f"{API}/driver_bhattas/{bid}", timeout=15)
        except Exception:
            pass
    for pid in _pb_created:
        try:
            s.delete(f"{API}/purchase_bills/{pid}", timeout=15)
        except Exception:
            pass


def _mk(client, date=DAY, amount=200, extra=None):
    payload = {"driverId": TEST_DRIVER, "date": date, "amount": amount}
    if extra:
        payload.update(extra)
    r = client.post(f"{API}/driver_bhattas", json=payload, timeout=15)
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:300]}"
    body = r.json()
    _b_created.append(body["id"])
    return body


def _mine(client):
    g = client.get(f"{API}/driver_bhattas", timeout=15)
    assert g.status_code == 200
    return [b for b in g.json() if b.get("driverId") == TEST_DRIVER]


class TestLoadWiseBhatta:
    """Load-wise bhatta: tripId/tripLabel round-trip + same-date multi-load."""

    def test_trip_fields_round_trip(self, client):
        """Model must accept and return tripId + tripLabel."""
        trip_id = f"TEST_trip_{uuid.uuid4().hex[:8]}"
        body = _mk(client, amount=200, extra={
            "tripId": trip_id,
            "tripLabel": "DC 101 · TEST Customer",
        })
        assert body["tripId"] == trip_id, "tripId not echoed on create"
        assert body["tripLabel"] == "DC 101 · TEST Customer"
        g = client.get(f"{API}/driver_bhattas", timeout=15)
        match = [b for b in g.json() if b["id"] == body["id"]]
        assert match, "created bhatta not persisted"
        assert match[0]["tripId"] == trip_id
        assert match[0]["tripLabel"] == "DC 101 · TEST Customer"
        assert "_id" not in match[0]

    def test_two_loads_same_date_stay_separate(self, client):
        """1 load ₹200, 2 loads ₹400 — no daily merge at API level."""
        t1 = f"TEST_trip_{uuid.uuid4().hex[:8]}"
        t2 = f"TEST_trip_{uuid.uuid4().hex[:8]}"
        b1 = _mk(client, amount=200, extra={"tripId": t1, "tripLabel": "DC 201"})
        b2 = _mk(client, amount=200, extra={"tripId": t2, "tripLabel": "DC 202"})
        assert b1["id"] != b2["id"]
        day_rows = [b for b in _mine(client) if b["date"] == DAY]
        ids = {b["id"] for b in day_rows}
        assert b1["id"] in ids and b2["id"] in ids, (
            "same-date loads were merged — expected separate rows"
        )
        total = sum(b["amount"] for b in day_rows)
        assert total >= 400, f"day total wrong: {total}"

    def test_row_clear_leaves_sibling_load_pending(self, client):
        """Clearing ONE load must not touch the other load of same day."""
        pend = [b for b in _mine(client) if b["status"] != "paid"]
        assert len(pend) >= 2, "need >=2 pending loads for this test"
        target, sibling = pend[0], pend[1]
        r = client.patch(
            f"{API}/driver_bhattas/{target['id']}",
            json={"status": "paid", "paidAt": datetime.now(timezone.utc).isoformat()},
            timeout=15,
        )
        assert r.status_code == 200
        after = {b["id"]: b for b in _mine(client)}
        assert after[target["id"]]["status"] == "paid"
        assert after[sibling["id"]]["status"] != "paid", (
            "clearing one load flipped the sibling too"
        )

    def test_day_clear_pays_all_that_date_keeps_history(self, client):
        """Day-level clear: every pending row of DAY flips paid; rows remain."""
        day_rows = [b for b in _mine(client) if b["date"] == DAY]
        assert day_rows, "no rows for clear-day test"
        now = datetime.now(timezone.utc).isoformat()
        for b in day_rows:
            if b["status"] != "paid":
                r = client.patch(
                    f"{API}/driver_bhattas/{b['id']}",
                    json={"status": "paid", "paidAt": now},
                    timeout=15,
                )
                assert r.status_code == 200
        after = [b for b in _mine(client) if b["date"] == DAY]
        assert len(after) == len(day_rows), "history rows lost after day clear"
        assert all(b["status"] == "paid" for b in after)
        assert all(b.get("paidAt") for b in after)

    def test_trip_linked_edit_updates_same_row(self, client):
        """Idempotency by tripId is client-side; server must PATCH the same
        row cleanly (edit amount/label) without creating a duplicate."""
        trip_id = f"TEST_trip_{uuid.uuid4().hex[:8]}"
        b = _mk(client, date="2026-01-27", amount=300,
                extra={"tripId": trip_id, "tripLabel": "DC 301"})
        r = client.patch(
            f"{API}/driver_bhattas/{b['id']}",
            json={"amount": 350, "tripLabel": "DC 301 (edited)"},
            timeout=15,
        )
        assert r.status_code == 200
        rows = [x for x in _mine(client) if x.get("tripId") == trip_id]
        assert len(rows) == 1, "edit created a duplicate trip-linked row"
        assert rows[0]["amount"] == 350
        assert rows[0]["tripLabel"] == "DC 301 (edited)"


class TestSyncCarriesBhatta:
    """Sync must include driver_bhattas with the load-wise fields."""

    def test_delta_sync_has_trip_fields(self, client):
        since = datetime.now(timezone.utc).isoformat()
        time.sleep(1)
        trip_id = f"TEST_trip_{uuid.uuid4().hex[:8]}"
        b = _mk(client, date="2026-01-28", amount=180,
                extra={"tripId": trip_id, "tripLabel": "DC 401"})
        r = client.get(f"{API}/sync", params={"since": since}, timeout=20)
        assert r.status_code == 200
        rows = [x for x in r.json().get("driver_bhattas", []) if x["id"] == b["id"]]
        assert rows, "delta sync missing new bhatta"
        assert rows[0].get("tripId") == trip_id
        assert rows[0].get("tripLabel") == "DC 401"

    def test_full_sync_key_present(self, client):
        r = client.get(f"{API}/sync", timeout=30)
        assert r.status_code == 200
        assert "driver_bhattas" in r.json()


class TestRegressions:
    """Regression: trips list + purchase_bills DD-MM-YYYY date round-trip."""

    def test_trips_endpoint_healthy(self, client):
        r = client.get(f"{API}/trips", timeout=20)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_purchase_bill_date_round_trip(self, client):
        payload = {
            "sellerName": "TEST_LWSeller",
            "invoiceNo": f"TEST-LW-{uuid.uuid4().hex[:6]}",
            "invoiceDate": "26-01-2026",
            "taxableAmount": 500,
            "totalAmount": 590,
        }
        r = client.post(f"{API}/purchase_bills", json=payload, timeout=15)
        assert r.status_code in (200, 201), f"{r.status_code} {r.text[:300]}"
        body = r.json()
        _pb_created.append(body["id"])
        assert body["invoiceDate"] == "26-01-2026"
        g = client.get(f"{API}/purchase_bills", timeout=15)
        match = [b for b in g.json() if b["id"] == body["id"]]
        assert match and match[0]["invoiceDate"] == "26-01-2026"
