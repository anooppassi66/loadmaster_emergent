"""Iteration 40 — Driver Daily Bhatta manager (/driver-bhatta) backend tests.

Covers the manager-screen flows end-to-end at the API level:
  - Multiple pending entries per driver, each a separate date-wise record
  - Row-level Clear (mark paid) keeps the record in date-wise history
  - Card-level Clear/Paid (bulk mark paid) moves ALL pending to paid,
    history retained, mixed pending/paid listing is correct
  - Soft delete removes a single day entry
  - Delta sync reflects mark-paid updates
  - Regression: purchase_bills CRUD intact (invoiceDate round-trips)

Cleanup: every TEST_ row created here is soft-deleted at session end.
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
TEST_DRIVER = f"TEST_bmgr_{uuid.uuid4().hex[:8]}"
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


def _mk(client, date, amount):
    r = client.post(
        f"{API}/driver_bhattas",
        json={"driverId": TEST_DRIVER, "date": date, "amount": amount, "note": "TEST_mgr"},
        timeout=15,
    )
    assert r.status_code in (200, 201), f"create failed: {r.status_code} {r.text[:300]}"
    body = r.json()
    _b_created.append(body["id"])
    return body


def _mine(client):
    g = client.get(f"{API}/driver_bhattas", timeout=15)
    assert g.status_code == 200
    return [b for b in g.json() if b.get("driverId") == TEST_DRIVER]


def _pay(client, bid):
    return client.patch(
        f"{API}/driver_bhattas/{bid}",
        json={"status": "paid", "paidAt": datetime.now(timezone.utc).isoformat()},
        timeout=15,
    )


class TestBhattaManagerFlows:
    """Flows backing the new /driver-bhatta driver-wise manager screen."""

    def test_row_clear_keeps_datewise_history(self, client):
        """Row-level Clear moves one pending day to Paid but the dated
        record must still exist (history kept)."""
        b1 = _mk(client, "2026-01-21", 200)
        _mk(client, "2026-01-22", 300)
        r = _pay(client, b1["id"])
        assert r.status_code == 200
        mine = _mine(client)
        ids = {b["id"] for b in mine}
        assert b1["id"] in ids, "cleared entry vanished from history"
        rec = [b for b in mine if b["id"] == b1["id"]][0]
        assert rec["status"] == "paid"
        assert rec["date"] == "2026-01-21", "date changed after clear"
        assert rec["paidAt"], "paidAt not stamped"

    def test_card_clear_all_pending_keeps_history_and_splits(self, client):
        """Card-level Clear/Paid: every pending row flips to paid, the
        date-wise records all remain, and pending/paid split is exact."""
        pend = [b for b in _mine(client) if b["status"] != "paid"]
        assert pend, "expected pending rows to exist for bulk clear"
        for b in pend:
            r = _pay(client, b["id"])
            assert r.status_code == 200
        mine = _mine(client)
        assert mine, "history lost after clear-all"
        assert all(b["status"] == "paid" for b in mine), (
            "some entries still pending after clear-all"
        )
        # re-add one pending -> split must show 1 pending + rest paid
        nb = _mk(client, "2026-01-23", 150)
        mine = _mine(client)
        pending = [b for b in mine if b["status"] != "paid"]
        paid = [b for b in mine if b["status"] == "paid"]
        assert len(pending) == 1 and pending[0]["id"] == nb["id"]
        assert len(paid) >= 2

    def test_delete_single_day_entry(self, client):
        b = _mk(client, "2026-01-24", 175)
        d = client.delete(f"{API}/driver_bhattas/{b['id']}", timeout=15)
        assert d.status_code == 200
        assert b["id"] not in {x["id"] for x in _mine(client)}

    def test_delta_sync_reflects_mark_paid(self, client):
        since = datetime.now(timezone.utc).isoformat()
        time.sleep(1)
        b = _mk(client, "2026-01-25", 210)
        r = _pay(client, b["id"])
        assert r.status_code == 200
        s = client.get(f"{API}/sync", params={"since": since}, timeout=20)
        assert s.status_code == 200
        rows = [x for x in s.json().get("driver_bhattas", []) if x["id"] == b["id"]]
        assert rows and rows[0]["status"] == "paid", (
            "delta sync did not surface the paid update"
        )


class TestPurchaseBillsRegression:
    """Regression: purchase bills CRUD + invoiceDate round-trip (NaN fix)."""

    def test_create_and_read_back_invoice_date(self, client):
        payload = {
            "sellerName": "TEST_Seller",
            "invoiceNo": f"TEST-INV-{uuid.uuid4().hex[:6]}",
            "invoiceDate": "2026-01-15",
            "taxableAmount": 1000,
            "gstAmount": 180,
        }
        r = client.post(f"{API}/purchase_bills", json=payload, timeout=15)
        assert r.status_code in (200, 201), f"{r.status_code} {r.text[:300]}"
        body = r.json()
        _pb_created.append(body["id"])
        assert body["invoiceDate"] == "2026-01-15"
        assert "_id" not in body
        g = client.get(f"{API}/purchase_bills", timeout=15)
        match = [b for b in g.json() if b["id"] == body["id"]]
        assert match and match[0]["invoiceDate"] == "2026-01-15"
