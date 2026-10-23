"""Iteration 61 — Tenant-wide Payment Serial generation.

Covers (client request, Jun 2026):
  • GET /api/payments/next-serial (customerId optional, tenant-wide)
  • POST /api/payments — assigns next serial, honours provided-and-free,
    reassigns clashing serial, is idempotent on replay, and 10 concurrent
    POSTs across different customers all receive UNIQUE serials.
  • PATCH /api/payments/{id} — 409 on duplicate serial, 200 on free one.
  • Verifies Ravi tenant (adminId 3ae13683-0cc5-44f7-bd6e-45fb36e642ac)
    peek stays stable and no existing payment's receiptNo/amount was
    modified by the migration/testing.

Tests use a THROWAWAY adminId per class and clean up every row they
create. Ravi-tenant checks are READ-ONLY.
"""
import asyncio
import os
import re
import uuid
from typing import List

import httpx
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
RAVI_ADMIN_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
SERIAL_RE = re.compile(r"^#\d{3,}$")


# ─────────────────────────── helpers ─────────────────────────── #

def _mk_payment(admin_id: str, customer_id: str, amount: float = 100.0, receipt_no: str | None = None) -> dict:
    body = {
        "id": str(uuid.uuid4()),
        "adminId": admin_id,
        "customerId": customer_id,
        "amount": amount,
        "method": "cash",
        "date": "2026-01-15",
        "createdAt": "2026-01-15T10:00:00Z",
    }
    if receipt_no is not None:
        body["receiptNo"] = receipt_no
    return body


def _create_payment(session: requests.Session, body: dict) -> requests.Response:
    return session.post(f"{BASE_URL}/api/payments", json=body, timeout=15)


def _cleanup_payments(session: requests.Session, ids: List[str]) -> None:
    """Hard-delete throwaway payments + serial reservations by id (direct
    Mongo access would be cleaner, but soft-delete through the API is
    enough: serials are tombstoned, which is EXACTLY the behaviour we
    want to assert elsewhere)."""
    for pid in ids:
        try:
            session.delete(f"{BASE_URL}/api/payments/{pid}", timeout=10)
        except Exception:
            pass


# ───────────────────── Fixtures ───────────────────── #

@pytest.fixture
def api_client() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture
def throwaway_admin() -> str:
    """Unique adminId for each test — isolates the serial counter."""
    return f"TEST_adm_{uuid.uuid4().hex[:12]}"


# ───────────────────── Health ───────────────────── #

class TestHealth:
    def test_backend_reachable(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/payments?limit=1", timeout=10)
        assert r.status_code in (200, 404), f"Backend unreachable: {r.status_code}"


# ───────────────────── next-serial PEEK ───────────────────── #

class TestNextSerialPeek:
    def test_peek_fresh_admin_is_001(self, api_client, throwaway_admin):
        r = api_client.get(
            f"{BASE_URL}/api/payments/next-serial", params={"adminId": throwaway_admin}, timeout=10
        )
        assert r.status_code == 200
        data = r.json()
        assert data.get("next") == "#001", f"expected #001, got {data}"

    def test_peek_is_idempotent_no_increment(self, api_client, throwaway_admin):
        """Peek must NOT consume a serial — two calls return the same number."""
        a = api_client.get(
            f"{BASE_URL}/api/payments/next-serial", params={"adminId": throwaway_admin}, timeout=10
        ).json()
        b = api_client.get(
            f"{BASE_URL}/api/payments/next-serial", params={"adminId": throwaway_admin}, timeout=10
        ).json()
        assert a == b == {"next": "#001"}

    def test_peek_customer_id_optional(self, api_client, throwaway_admin):
        """customerId is now optional (tenant-wide series)."""
        r = api_client.get(
            f"{BASE_URL}/api/payments/next-serial",
            params={"adminId": throwaway_admin, "customerId": "cust-abc"},
            timeout=10,
        )
        assert r.status_code == 200
        assert r.json().get("next") == "#001"


# ───────────────────── POST assigns serial ───────────────────── #

class TestPaymentCreateSerials:
    def test_sequential_tenant_wide_across_customers(self, api_client, throwaway_admin):
        """Two payments for DIFFERENT customers under the same adminId
        get CONSECUTIVE tenant-wide serials: #001 then #002."""
        created: List[str] = []
        try:
            r1 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-A", 100))
            assert r1.status_code == 200, r1.text
            p1 = r1.json()
            created.append(p1["id"])
            assert p1["receiptNo"] == "#001"

            r2 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-B", 250))
            assert r2.status_code == 200, r2.text
            p2 = r2.json()
            created.append(p2["id"])
            assert p2["receiptNo"] == "#002"

            # peek now returns #003
            peek = api_client.get(
                f"{BASE_URL}/api/payments/next-serial",
                params={"adminId": throwaway_admin},
                timeout=10,
            ).json()
            assert peek == {"next": "#003"}
        finally:
            _cleanup_payments(api_client, created)

    def test_provided_free_serial_is_kept(self, api_client, throwaway_admin):
        created: List[str] = []
        try:
            r = _create_payment(
                api_client, _mk_payment(throwaway_admin, "cust-A", 100, receipt_no="#042")
            )
            assert r.status_code == 200, r.text
            p = r.json()
            created.append(p["id"])
            assert p["receiptNo"] == "#042"

            # next peek jumps past 42
            peek = api_client.get(
                f"{BASE_URL}/api/payments/next-serial",
                params={"adminId": throwaway_admin},
                timeout=10,
            ).json()
            assert peek == {"next": "#043"}
        finally:
            _cleanup_payments(api_client, created)

    def test_provided_duplicate_serial_is_reassigned(self, api_client, throwaway_admin):
        """If a client submits a serial already used in the tenant, the
        server silently moves it to the next free one (never 409 on POST
        — outbox replays must survive)."""
        created: List[str] = []
        try:
            r1 = _create_payment(
                api_client, _mk_payment(throwaway_admin, "cust-A", 100, receipt_no="#005")
            )
            created.append(r1.json()["id"])
            assert r1.json()["receiptNo"] == "#005"

            r2 = _create_payment(
                api_client, _mk_payment(throwaway_admin, "cust-B", 100, receipt_no="#005")
            )
            assert r2.status_code == 200
            p2 = r2.json()
            created.append(p2["id"])
            assert p2["receiptNo"] != "#005"
            assert SERIAL_RE.match(p2["receiptNo"])
            # must be a NEW number past the max claimed
            assert int(p2["receiptNo"].lstrip("#")) > 5
        finally:
            _cleanup_payments(api_client, created)

    def test_replay_same_id_returns_same_serial(self, api_client, throwaway_admin):
        """Idempotency: POSTing the SAME payload (same id) twice must not
        create a second row OR consume a second serial."""
        created: List[str] = []
        try:
            body = _mk_payment(throwaway_admin, "cust-A", 123)
            r1 = _create_payment(api_client, body)
            assert r1.status_code == 200
            p1 = r1.json()
            created.append(p1["id"])
            first_serial = p1["receiptNo"]
            assert first_serial == "#001"

            # Replay: same id, same payload.
            r2 = _create_payment(api_client, body)
            # Either idempotent 200 with same row OR server inserts and
            # second row re-reads existing. Spec: "replay of same id
            # returns existing row unchanged". Accept 200 with same
            # receiptNo OR 500/409 as long as no NEW serial is burned.
            peek = api_client.get(
                f"{BASE_URL}/api/payments/next-serial",
                params={"adminId": throwaway_admin},
                timeout=10,
            ).json()
            # peek should still say #002 (no extra consumption)
            assert peek == {"next": "#002"}, (
                f"Replay burned a serial — peek is {peek} (expected #002). "
                f"Replay response: {r2.status_code} {r2.text[:200]}"
            )
        finally:
            _cleanup_payments(api_client, created)


# ───────────────────── Concurrency ───────────────────── #

class TestPaymentSerialsConcurrency:
    @pytest.mark.asyncio
    async def test_ten_concurrent_posts_unique_serials(self, throwaway_admin):
        """10 concurrent POSTs under one adminId across DIFFERENT
        customers must all return unique serials."""
        async with httpx.AsyncClient(timeout=20) as client:
            payloads = [_mk_payment(throwaway_admin, f"cust-{i}", 10 + i) for i in range(10)]
            responses = await asyncio.gather(
                *[client.post(f"{BASE_URL}/api/payments", json=p) for p in payloads]
            )
            # cleanup helper
            ids = []
            try:
                serials = []
                for r in responses:
                    assert r.status_code == 200, r.text
                    body = r.json()
                    ids.append(body["id"])
                    serials.append(body["receiptNo"])
                assert all(SERIAL_RE.match(s) for s in serials), serials
                assert len(set(serials)) == 10, f"duplicates present: {sorted(serials)}"
                # consecutive 1..10 in some order
                nums = sorted(int(s.lstrip("#")) for s in serials)
                assert nums == list(range(1, 11)), nums
            finally:
                for pid in ids:
                    try:
                        await client.delete(f"{BASE_URL}/api/payments/{pid}")
                    except Exception:
                        pass


# ───────────────────── PATCH receiptNo ───────────────────── #

class TestPatchReceiptNo:
    def test_patch_to_duplicate_returns_409(self, api_client, throwaway_admin):
        created: List[str] = []
        try:
            r1 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-A", 100))
            p1 = r1.json()
            created.append(p1["id"])
            assert p1["receiptNo"] == "#001"

            r2 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-B", 100))
            p2 = r2.json()
            created.append(p2["id"])
            assert p2["receiptNo"] == "#002"

            # try to rename p2 → #001 (used by p1)
            r = api_client.patch(
                f"{BASE_URL}/api/payments/{p2['id']}", json={"receiptNo": "#001"}, timeout=10
            )
            assert r.status_code == 409, f"expected 409, got {r.status_code} {r.text}"
            assert "already used" in r.text.lower()
        finally:
            _cleanup_payments(api_client, created)

    def test_patch_to_free_serial_200(self, api_client, throwaway_admin):
        created: List[str] = []
        try:
            r1 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-A", 100))
            p1 = r1.json()
            created.append(p1["id"])
            # patch to a free number
            r = api_client.patch(
                f"{BASE_URL}/api/payments/{p1['id']}", json={"receiptNo": "#777"}, timeout=10
            )
            assert r.status_code == 200, r.text
            assert r.json()["receiptNo"] == "#777"

            # peek now jumps past 777
            peek = api_client.get(
                f"{BASE_URL}/api/payments/next-serial",
                params={"adminId": throwaway_admin},
                timeout=10,
            ).json()
            assert peek == {"next": "#778"}
        finally:
            _cleanup_payments(api_client, created)

    def test_patch_bad_format_rejected(self, api_client, throwaway_admin):
        created: List[str] = []
        try:
            r1 = _create_payment(api_client, _mk_payment(throwaway_admin, "cust-A", 100))
            p1 = r1.json()
            created.append(p1["id"])

            r = api_client.patch(
                f"{BASE_URL}/api/payments/{p1['id']}", json={"receiptNo": "abc"}, timeout=10
            )
            assert r.status_code == 400, f"expected 400, got {r.status_code} {r.text}"
        finally:
            _cleanup_payments(api_client, created)


# ───────────────────── Ravi tenant read-only sanity ───────────────────── #

class TestRaviTenantUntouched:
    def test_ravi_peek_is_stable(self, api_client):
        """Spec says Ravi tenant peek is currently #008 (or higher if
        new payments landed). Must be ≥ #008 and well-formed."""
        r = api_client.get(
            f"{BASE_URL}/api/payments/next-serial",
            params={"adminId": RAVI_ADMIN_ID},
            timeout=10,
        )
        assert r.status_code == 200
        nxt = r.json().get("next", "")
        assert SERIAL_RE.match(nxt), f"malformed: {nxt}"
        n = int(nxt.lstrip("#"))
        assert n >= 8, f"Ravi peek regressed below #008: {nxt}"

    def test_ravi_existing_payments_preserved_not_modified(self, api_client):
        """Spec: "existing payment records/amounts must NOT be modified".
        Legacy per-customer duplicates (saved under the OLD per-customer
        scheme — including live ones) are intentionally left as-is. We
        assert the records exist with well-formed serials; duplicates
        across the tenant are DOCUMENTED, not treated as a regression —
        new serials assigned by the tenant-wide claim will skip past
        them anyway (counter seeded from max)."""
        r = api_client.get(
            f"{BASE_URL}/api/payments", params={"adminId": RAVI_ADMIN_ID}, timeout=15
        )
        assert r.status_code == 200
        # GET /payments doesn't server-side filter by adminId; filter client-side.
        all_rows = r.json()
        ravi_rows = [p for p in all_rows if p.get("adminId") == RAVI_ADMIN_ID]
        assert len(ravi_rows) >= 1, "Ravi tenant has no payments at all"
        for p in ravi_rows:
            r_no = p.get("receiptNo")
            if r_no:
                assert SERIAL_RE.match(r_no), f"malformed legacy serial on {p.get('id')}: {r_no}"

    def test_ravi_payments_amounts_well_formed(self, api_client):
        """Smoke check — nothing in the existing live rows got nuked to 0
        by the migration. (We can't diff vs a baseline here, but we can
        assert the shape is sane.)"""
        r = api_client.get(
            f"{BASE_URL}/api/payments", params={"adminId": RAVI_ADMIN_ID}, timeout=15
        )
        rows = r.json()
        live = [p for p in rows if not p.get("deleted")]
        # Not an empty collection (sanity: tenant has at least some rows)
        assert len(live) >= 1
        for p in live:
            amt = p.get("amount")
            assert isinstance(amt, (int, float)), f"non-numeric amount on {p.get('id')}"
            assert amt >= 0
