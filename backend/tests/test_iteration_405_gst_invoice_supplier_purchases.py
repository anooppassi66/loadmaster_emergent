"""Iteration 405 — GST Invoice Tracker (purchase_bills gstPercent/reminderDate)
and Supplier manual purchases (/api/supplier_purchases) CRUD + /api/sync. Admin Ravi.
All rows TEST_ prefixed and deleted by id at teardown.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ST = {"bills": [], "sp": [], "sup": []}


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
    for p in ST["sp"]:
        sess.delete(f"{API}/supplier_purchases/{p}")
    for c in ST["sup"]:
        sess.delete(f"{API}/customers/{c}")


def _find(s, coll, oid):
    return next((r for r in s.get(f"{API}/{coll}").json() if r.get("id") == oid), None)


# --- Supplier setup (Customer with partyType=supplier)
def test_create_supplier(s):
    sid = "TEST_sup_" + uuid.uuid4().hex[:8]
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": s.admin_id, "name": "TEST_Supplier405",
                                         "phone": "9000040500", "partyType": "supplier", "openingBalance": 0})
    assert r.status_code in (200, 201), r.text
    ST["sup"].append(sid)
    ST["sid"] = sid


# --- GST invoice with gstPercent + reminderDate persists
def test_purchase_bill_gst_fields(s):
    bid = "TEST_pb_" + uuid.uuid4().hex[:8]
    ST["bills"].append(bid)
    r = s.post(f"{API}/purchase_bills", json={
        "id": bid, "adminId": s.admin_id, "supplierId": ST["sid"], "sellerName": "TEST_Supplier405",
        "invoiceNo": "TEST-INV-405", "invoiceDate": "05-11-2026", "taxableAmount": 50000,
        "gstPercent": 18, "totalAmount": 59000, "reminderDate": "20-12-2026", "invoiceStatus": "received",
    })
    assert r.status_code in (200, 201), r.text
    got = _find(s, "purchase_bills", bid)
    assert got and got["gstPercent"] == 18 and got["reminderDate"] == "20-12-2026"
    assert got["totalAmount"] == 59000 and got["supplierId"] == ST["sid"]
    assert got["returnStatus"] == "pending" and "_id" not in got
    ST["bid"] = bid


# --- Mark filed then undo (PATCH) persists
def test_purchase_bill_filed_and_undo(s):
    bid = ST["bid"]
    r = s.patch(f"{API}/purchase_bills/{bid}", json={"returnStatus": "filed", "gstPercent": 12, "reminderDate": "21-12-2026"})
    assert r.status_code == 200, r.text
    got = _find(s, "purchase_bills", bid)
    assert got["returnStatus"] == "filed" and got["gstPercent"] == 12 and got["reminderDate"] == "21-12-2026"
    s.patch(f"{API}/purchase_bills/{bid}", json={"returnStatus": "pending"})
    assert _find(s, "purchase_bills", bid)["returnStatus"] == "pending"


# --- supplier_purchases CRUD
def test_supplier_purchase_create(s):
    pid = "TEST_sp_" + uuid.uuid4().hex[:8]
    r = s.post(f"{API}/supplier_purchases", json={"id": pid, "adminId": s.admin_id, "supplierId": ST["sid"],
                                                   "amount": 1500, "date": "2026-11-20T10:00:00.000Z", "note": "TEST_note"})
    assert r.status_code in (200, 201), r.text
    ST["sp"].append(pid)
    got = _find(s, "supplier_purchases", pid)
    assert got and got["amount"] == 1500 and got["supplierId"] == ST["sid"] and got["note"] == "TEST_note"
    assert "_id" not in got
    ST["pid"] = pid


def test_supplier_purchase_validation(s):
    r = s.post(f"{API}/supplier_purchases", json={"id": "TEST_sp_bad", "adminId": s.admin_id,
                                                   "supplierId": ST["sid"], "amount": 0, "date": "2026-11-20"})
    assert r.status_code == 422, r.text
    r = s.post(f"{API}/supplier_purchases", json={"id": "TEST_sp_bad2", "adminId": s.admin_id, "amount": 10, "date": "2026-11-20"})
    assert r.status_code == 422, r.text


def test_supplier_purchase_update(s):
    r = s.patch(f"{API}/supplier_purchases/{ST['pid']}", json={"amount": 2500, "note": "TEST_edit"})
    assert r.status_code == 200, r.text
    got = _find(s, "supplier_purchases", ST["pid"])
    assert got["amount"] == 2500 and got["note"] == "TEST_edit"


def test_sync_includes_supplier_purchases_and_gst_fields(s):
    d = s.get(f"{API}/sync").json()
    assert "supplier_purchases" in d
    assert any(r.get("id") == ST["pid"] for r in d["supplier_purchases"])
    pb = next((r for r in d.get("purchase_bills", []) if r.get("id") == ST["bid"]), None)
    assert pb and pb.get("gstPercent") == 12 and pb.get("reminderDate") == "21-12-2026"


def test_supplier_purchase_delete(s):
    r = s.delete(f"{API}/supplier_purchases/{ST['pid']}")
    assert r.status_code in (200, 204), r.text
    assert _find(s, "supplier_purchases", ST["pid"]) is None


def test_supplier_purchase_tenant_isolation(s):
    # Unauthenticated list must be rejected
    r = requests.get(f"{API}/supplier_purchases")
    assert r.status_code == 401
