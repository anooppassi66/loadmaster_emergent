"""Iteration 57 — Backend tests for the 'Convert Trips to GST Invoice' bottom
sheet feature on the Customer Ledger (customer/[id].tsx).

Covers:
  - ESSEN INFRA GST customer + uninvoiced trips with DC numbers (test data pool)
  - Atomic server-side invoice counter (next-invoice) — no duplicates,
    sequential + concurrent increments
  - peek-counters is read-only (preview must NOT burn a number)
  - Quote/invoice CRUD: an invoice created with a custom `date` (picked in the
    sheet) persists that date separately from `createdAt`
  - No duplicate invoice numbers across the admin's tenant
"""
import os
import threading
import uuid

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # fall back to frontend/.env
    try:
        with open("/app/frontend/.env") as f:
            for line in f:
                if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip()
    except Exception:
        pass
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not available"

ADMIN_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"  # Ravi's tenant
ESSEN_ID = "mv65arz8-fs15ca3"  # ESSEN INFRA (GST customer)


@pytest.fixture
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


class TestHealth:
    """Basic API health."""

    def test_health(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/health")
        assert r.status_code == 200
        assert r.json().get("status") == "ok"


class TestEssenInfraDataPool:
    """The GST customer used for the convert-sheet test must exist and
    have uninvoiced, DC-numbered trips (the pool the sheet lists)."""

    def test_customer_exists_and_is_gst(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/customers")
        assert r.status_code == 200
        cust = next((c for c in r.json() if c.get("id") == ESSEN_ID), None)
        assert cust is not None, "ESSEN INFRA customer missing"
        assert (cust.get("gstin") or "").strip(), "ESSEN INFRA must be a GST customer (gstin set)"

    def test_uninvoiced_trips_have_dc_numbers(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/trips?customerId={ESSEN_ID}")
        assert r.status_code == 200
        trips = r.json()
        uninvoiced = [
            t for t in trips
            if not t.get("invoicedInInvoiceId")
            and t.get("status") not in ("new", "loading")
        ]
        assert len(uninvoiced) > 0, "no uninvoiced trips left for ESSEN INFRA"
        with_dc = [t for t in uninvoiced if str(t.get("dcNo") or "").strip()]
        assert with_dc, "uninvoiced trips have no DC numbers"
        # The sort test needs >= 2 same-date trips with distinct DC numbers.
        from collections import Counter
        dates = Counter(str(t.get("date", ""))[:10] for t in with_dc)
        assert any(v >= 2 for v in dates.values()), \
            "need >=2 same-date uninvoiced trips with DCs to verify DC-desc sort"


class TestInvoiceCounter:
    """Server-side atomic invoice counter used by the convert sheet.
    NOTE: these tests intentionally increment the counter (burn numbers)
    to prove atomicity — that is the designed behavior."""

    def test_peek_counters_is_readonly(self, api_client):
        r1 = api_client.get(f"{BASE_URL}/api/business-settings/peek-counters?adminId={ADMIN_ID}")
        assert r1.status_code == 200
        r2 = api_client.get(f"{BASE_URL}/api/business-settings/peek-counters?adminId={ADMIN_ID}")
        assert r2.status_code == 200
        assert r1.json()["invoiceCounter"] == r2.json()["invoiceCounter"], \
            "peek-counters must not increment the counter"

    def test_next_invoice_sequential_increment(self, api_client):
        r1 = api_client.post(f"{BASE_URL}/api/business-settings/next-invoice?adminId={ADMIN_ID}")
        assert r1.status_code == 200
        n1 = r1.json()["invoiceCounter"]
        r2 = api_client.post(f"{BASE_URL}/api/business-settings/next-invoice?adminId={ADMIN_ID}")
        assert r2.status_code == 200
        n2 = r2.json()["invoiceCounter"]
        assert n2 == n1 + 1, f"counter not sequential: {n1} -> {n2}"

    def test_next_invoice_concurrent_no_duplicates(self, api_client):
        results = []
        lock = threading.Lock()

        def hit():
            r = requests.post(f"{BASE_URL}/api/business-settings/next-invoice?adminId={ADMIN_ID}")
            with lock:
                results.append(r.json()["invoiceCounter"])

        threads = [threading.Thread(target=hit) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert len(results) == 6
        assert len(set(results)) == 6, f"duplicate counter values under concurrency: {sorted(results)}"


class TestInvoiceDatePersistence:
    """POST /api/quotes with a picked invoice `date` — the date must be
    stored verbatim (YYYY-MM-DD) while `createdAt` stays the real
    creation timestamp. Verifies the sheet's date field actually lands
    on the invoice record."""

    def test_create_invoice_with_custom_date(self, api_client):
        qid = f"TEST_it57-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": qid,
            "adminId": ADMIN_ID,
            "number": "INV-TEST-IT57",
            "documentType": "invoice",
            "status": "sent",
            "date": "2026-10-12",  # picked invoice date (12 Oct 2026)
            "customerId": ESSEN_ID,
            "billToName": "TEST ESSEN INFRA",
            "billToGstin": "IYJHJGJYHBBGGHH",
            "placeOfSupply": "Telangana (36)",
            "items": [{"name": "TEST Sand", "description": "", "hsn": "25051011",
                       "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 1000.0,
            "cgstAmount": 25.0,
            "sgstAmount": 25.0,
            "total": 1050.0,
            "notes": "TEST iteration 57 — custom invoice date persistence",
        }
        try:
            r = api_client.post(f"{BASE_URL}/api/quotes", json=payload)
            assert r.status_code == 200, f"create failed: {r.status_code} {r.text[:300]}"
            created = r.json()
            assert created.get("id") == qid

            # GET back and verify date persisted separately from createdAt
            r2 = api_client.get(f"{BASE_URL}/api/quotes")
            assert r2.status_code == 200
            rec = next((q for q in r2.json() if q.get("id") == qid), None)
            assert rec is not None, "created invoice not found on GET"
            assert rec.get("date") == "2026-10-12", \
                f"picked invoice date not persisted: {rec.get('date')}"
            assert rec.get("createdAt"), "createdAt missing"
            assert not str(rec.get("createdAt", "")).startswith("2026-10-12T00:00:00"), \
                "createdAt must remain the real creation time, not the picked date"
            assert rec.get("documentType") == "invoice"
            assert rec.get("total") == 1050.0
            assert rec.get("cgstAmount") == 25.0 and rec.get("sgstAmount") == 25.0
        finally:
            api_client.delete(f"{BASE_URL}/api/quotes/{qid}")
        # Verify delete actually removed it (list should not contain id)
        r3 = api_client.get(f"{BASE_URL}/api/quotes")
        assert all(q.get("id") != qid for q in r3.json()), "TEST invoice cleanup failed"


class TestInvoiceNumberUniqueness:
    """No duplicate invoice numbers in the tenant (the atomic counter
    guarantee the sheet relies on)."""

    def test_no_duplicate_invoice_numbers(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/quotes")
        assert r.status_code == 200
        invs = [
            q for q in r.json()
            if q.get("documentType") == "invoice" and q.get("adminId") == ADMIN_ID
        ]
        nums = [q.get("number") for q in invs if q.get("number")]
        dupes = {n for n in nums if nums.count(n) > 1}
        assert not dupes, f"duplicate invoice numbers found: {dupes}"
