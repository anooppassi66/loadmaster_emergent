"""Iteration 50 — Customer Type (GST / Non-GST) backend tests.

Covers:
- Customer model accepts & returns customerType via POST /api/customers
- GET /api/sync round-trips customerType (push -> pull)
- PATCH /api/customers/{id} updates customerType (editable anytime)
- Legacy customers (no customerType) default to None (= Non-GST)
- Trip.billType round-trips via POST /api/trips + GET /api/sync
- Legacy trips (no billType) default to None (= Non-GST)
"""
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://customer-trips.preview.emergentagent.com"
).rstrip("/")
ADMIN_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"  # Admin Ravi


@pytest.fixture
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "X-User-Id": ADMIN_ID})
    return s


@pytest.fixture
def created_ids():
    """Track created customers/trips so we can soft-delete them after."""
    box = {"customers": [], "trips": []}
    yield box
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "X-User-Id": ADMIN_ID})
    for cid in box["customers"]:
        s.delete(f"{BASE_URL}/api/customers/{cid}")
    for tid in box["trips"]:
        s.delete(f"{BASE_URL}/api/trips/{tid}")


def _sync_customers(api_client):
    r = api_client.get(f"{BASE_URL}/api/sync", timeout=30)
    assert r.status_code == 200
    return {c["id"]: c for c in r.json()["customers"]}


def _sync_trips(api_client):
    r = api_client.get(f"{BASE_URL}/api/sync", timeout=30)
    assert r.status_code == 200
    return {t["id"]: t for t in r.json()["trips"]}


class TestHealth:
    def test_health(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/", timeout=15)
        assert r.status_code == 200
        assert "GSM Suppliers" in r.json().get("service", "")


class TestCustomerTypeSync:
    """Customer.customerType push/pull via the sync endpoints."""

    def test_create_gst_customer_and_sync_roundtrip(self, api_client, created_ids):
        cid = f"TEST-ct-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": cid,
            "adminId": ADMIN_ID,
            "name": "TEST GST Cust It50",
            "phone": "9000000001",
            "customerType": "gst",
            "createdAt": "2026-01-20T10:00:00.000Z",
        }
        r = api_client.post(f"{BASE_URL}/api/customers", json=payload, timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == cid
        assert body["customerType"] == "gst", f"POST response missing customerType: {body}"
        created_ids["customers"].append(cid)

        # GET /api/sync must return the same customerType
        customers = _sync_customers(api_client)
        assert cid in customers, "customer not present in /api/sync pull"
        assert customers[cid]["customerType"] == "gst"

    def test_customer_type_editable_to_non_gst(self, api_client, created_ids):
        cid = f"TEST-ct-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": cid,
            "adminId": ADMIN_ID,
            "name": "TEST GST->NonGST It50",
            "phone": "9000000002",
            "customerType": "gst",
            "createdAt": "2026-01-20T10:00:00.000Z",
        }
        r = api_client.post(f"{BASE_URL}/api/customers", json=payload, timeout=20)
        assert r.status_code == 200
        created_ids["customers"].append(cid)

        r2 = api_client.patch(
            f"{BASE_URL}/api/customers/{cid}", json={"customerType": "non_gst"}, timeout=20
        )
        assert r2.status_code == 200, r2.text
        assert r2.json()["customerType"] == "non_gst"

        customers = _sync_customers(api_client)
        assert customers[cid]["customerType"] == "non_gst"

    def test_legacy_customer_without_type_defaults_none(self, api_client, created_ids):
        """Legacy customers (no customerType field) must stay None → treated as Non-GST."""
        cid = f"TEST-ct-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": cid,
            "adminId": ADMIN_ID,
            "name": "TEST Legacy Cust It50",
            "phone": "9000000003",
            "createdAt": "2026-01-20T10:00:00.000Z",
        }
        r = api_client.post(f"{BASE_URL}/api/customers", json=payload, timeout=20)
        assert r.status_code == 200, r.text
        created_ids["customers"].append(cid)
        assert r.json().get("customerType") in (None, "non_gst")

        customers = _sync_customers(api_client)
        assert customers[cid].get("customerType") in (None, "non_gst")


class TestTripBillTypeSync:
    """Trip.billType push/pull (drives the All Trips GST / Non-GST tabs)."""

    def test_trip_billtype_gst_roundtrip(self, api_client, created_ids):
        tid = f"TEST-bt-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": tid,
            "adminId": ADMIN_ID,
            "customerId": "TEST-any-customer",
            "customerName": "TEST GST Cust It50",
            "date": "2026-01-20",
            "materialId": "TEST-material",
            "quantity": 10,
            "rate": 100,
            "amount": 1000,
            "status": "published",
            "billType": "gst",
            "createdAt": "2026-01-20T10:05:00.000Z",
        }
        r = api_client.post(f"{BASE_URL}/api/trips", json=payload, timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["billType"] == "gst"
        created_ids["trips"].append(tid)

        trips = _sync_trips(api_client)
        assert tid in trips
        assert trips[tid]["billType"] == "gst"

    def test_legacy_trip_without_billtype_defaults_none(self, api_client, created_ids):
        tid = f"TEST-bt-{uuid.uuid4().hex[:8]}"
        payload = {
            "id": tid,
            "adminId": ADMIN_ID,
            "customerId": "TEST-any-customer",
            "date": "2026-01-20",
            "materialId": "TEST-material",
            "quantity": 5,
            "rate": 50,
            "amount": 250,
            "status": "published",
            "createdAt": "2026-01-20T10:06:00.000Z",
        }
        r = api_client.post(f"{BASE_URL}/api/trips", json=payload, timeout=20)
        assert r.status_code == 200, r.text
        created_ids["trips"].append(tid)
        assert r.json().get("billType") is None

        trips = _sync_trips(api_client)
        assert trips[tid].get("billType") is None
