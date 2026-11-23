"""Iteration 404 — Invoice Tracker (purchase_bills) backend regression (Admin Ravi).

Covers: pending entry without invoiceNo/invoiceDate accepted + persisted,
category/vehicleId/paidDate fields, PATCH to received, return filed,
legacy (no invoiceStatus) defaults to 'received', /sync includes rows, delete.
All rows TEST_ prefixed and deleted by id at teardown.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ST = {"bills": []}


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    r = sess.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code}")
    d = r.json()
    sess.headers["Authorization"] = f"Bearer {d['sessionToken']}"
    sess.admin_id = d["id"]
    yield sess
    for b in ST["bills"]:
        sess.delete(f"{API}/purchase_bills/{b}")


def _find(s, oid):
    return next((r for r in s.get(f"{API}/purchase_bills").json() if r.get("id") == oid), None)


# --- Pending entry: vendor + amount only (no invoiceNo / invoiceDate)
def test_create_pending_without_invoice_fields(s):
    bid = "TEST_" + uuid.uuid4().hex[:10]
    ST["bills"].append(bid)
    r = s.post(f"{API}/purchase_bills", json={
        "id": bid, "adminId": s.admin_id, "sellerName": "TEST_TyreShop404",
        "category": "Tyres", "vehicleId": "TEST_veh", "paidDate": "15-01-2026",
        "invoiceStatus": "pending", "totalAmount": 12500,
    })
    assert r.status_code in (200, 201), r.text
    got = _find(s, bid)
    assert got is not None
    assert got["invoiceStatus"] == "pending"
    assert got["category"] == "Tyres"
    assert got["vehicleId"] == "TEST_veh"
    assert got["paidDate"] == "15-01-2026"
    assert got["invoiceNo"] == "" and got["invoiceDate"] == ""
    assert got["totalAmount"] == 12500
    assert got["returnStatus"] == "pending"
    assert "_id" not in got
    ST["pending"] = bid


# --- Mark received (PATCH) then return filed
def test_patch_to_received_then_filed(s):
    bid = ST["pending"]
    r = s.patch(f"{API}/purchase_bills/{bid}", json={
        "invoiceStatus": "received", "invoiceNo": "TEST-INV-404", "invoiceDate": "16-01-2026",
        "taxableAmount": 10593.22, "sellerGstin": "36ABCDE1234F1Z5",
    })
    assert r.status_code == 200, r.text
    got = _find(s, bid)
    assert got["invoiceStatus"] == "received" and got["invoiceNo"] == "TEST-INV-404"
    assert got["paidDate"] == "15-01-2026"
    r = s.patch(f"{API}/purchase_bills/{bid}", json={"returnStatus": "filed", "returnMarkedAt": "2026-01-16T00:00:00Z"})
    assert r.status_code == 200
    assert _find(s, bid)["returnStatus"] == "filed"


# --- Legacy payload (no invoiceStatus/category) defaults to received/Material
def test_legacy_defaults(s):
    bid = "TEST_" + uuid.uuid4().hex[:10]
    ST["bills"].append(bid)
    r = s.post(f"{API}/purchase_bills", json={
        "id": bid, "adminId": s.admin_id, "sellerName": "TEST_Legacy404",
        "invoiceNo": "L-1", "invoiceDate": "01-01-2026", "taxableAmount": 100, "totalAmount": 118,
    })
    assert r.status_code in (200, 201), r.text
    got = _find(s, bid)
    assert got["invoiceStatus"] == "received"
    assert got["category"] == "Material"


# --- Missing sellerName rejected
def test_missing_seller_rejected(s):
    r = s.post(f"{API}/purchase_bills", json={"id": "TEST_" + uuid.uuid4().hex[:8], "adminId": s.admin_id,
                                              "totalAmount": 10, "invoiceStatus": "pending"})
    assert r.status_code == 422


# --- /sync returns the new fields
def test_sync_contains_pending_fields(s):
    r = s.get(f"{API}/sync")
    assert r.status_code == 200
    rows = r.json().get("purchase_bills") or r.json().get("data", {}).get("purchase_bills") or []
    row = next((b for b in rows if b.get("id") == ST["pending"]), None)
    assert row is not None
    assert row.get("category") == "Tyres" and row.get("vehicleId") == "TEST_veh"


# --- Delete → gone from list
def test_delete(s):
    for bid in list(ST["bills"]):
        r = s.delete(f"{API}/purchase_bills/{bid}")
        assert r.status_code in (200, 204)
        assert _find(s, bid) is None
    ST["bills"].clear()
