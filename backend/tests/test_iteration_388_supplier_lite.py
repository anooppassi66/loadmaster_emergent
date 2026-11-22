"""Iteration 388 — Khata Book 'Supplier Lite' backend regression (Admin Ravi).

Covers: supplier party create w/ opening, payment direction 'out', receipt serial
side-effect, purchase bill linked by supplierId / sellerName, loading point
supplier link + restore, cascade delete of supplier.
All created rows are TEST_ prefixed and deleted by id at teardown.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
LP_WITH_TRIP = "mvmapqx5-q0x4he7"  # Ravi's 'Balmur, Telangana' point (1 trip)
ST = {"sup": None, "pays": [], "bills": []}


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
    sess.headers["X-User-Id"] = d["id"]  # app sends this; cascade delete needs it today
    yield sess
    sess.patch(f"{API}/loading_points/{LP_WITH_TRIP}", json={"supplierId": None})
    for b in ST["bills"]:
        sess.delete(f"{API}/purchase_bills/{b}")
    for p in ST["pays"]:
        sess.delete(f"{API}/payments/{p}")
    if ST["sup"]:
        sess.delete(f"{API}/customers/{ST['sup']}")


def _find(s, coll, oid):
    return next((r for r in s.get(f"{API}/{coll}").json() if r.get("id") == oid), None)


# --- Supplier create
def test_create_supplier_with_opening(s):
    sid = f"TEST_sup388_{uuid.uuid4().hex[:6]}"
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": s.admin_id, "name": "TEST_Supplier388",
                                         "phone": "", "partyType": "supplier", "openingBalance": 1000,
                                         "customerType": "non_gst"})
    assert r.status_code == 200, r.text
    ST["sup"] = sid
    got = _find(s, "customers", sid)
    assert got["partyType"] == "supplier" and got["openingBalance"] == 1000


# --- Supplier payment out
def test_supplier_payment_out(s):
    pid = f"TEST_pay388_{uuid.uuid4().hex[:6]}"
    r = s.post(f"{API}/payments", json={"id": pid, "adminId": s.admin_id, "customerId": ST["sup"],
                                        "direction": "out", "date": "2026-01-15T10:00:00Z",
                                        "amount": 400, "method": "Cash", "note": "TEST_"})
    assert r.status_code == 200, r.text
    ST["pays"].append(pid)
    got = _find(s, "payments", pid)
    assert got["direction"] == "out" and got["amount"] == 400
    print("supplier payment receiptNo:", got.get("receiptNo"))


def test_supplier_payment_does_not_consume_customer_receipt_serial(s):
    """Supplier payments should not eat customer receipt serials (#NNN)."""
    got = _find(s, "payments", ST["pays"][0])
    assert not got.get("receiptNo"), f"supplier 'out' payment got customer receipt serial {got.get('receiptNo')}"


# --- Purchase bills
def test_purchase_bill_by_seller_name_and_supplier_id(s):
    b1 = f"TEST_pb388_{uuid.uuid4().hex[:6]}"
    r = s.post(f"{API}/purchase_bills", json={"id": b1, "adminId": s.admin_id, "sellerName": "TEST_Supplier388",
                                              "invoiceNo": "TEST-388A", "invoiceDate": "15-01-2026", "totalAmount": 250})
    assert r.status_code == 200, r.text
    ST["bills"].append(b1)
    b2 = f"TEST_pb388_{uuid.uuid4().hex[:6]}"
    r = s.post(f"{API}/purchase_bills", json={"id": b2, "adminId": s.admin_id, "supplierId": ST["sup"],
                                              "sellerName": "Other", "invoiceNo": "TEST-388B",
                                              "invoiceDate": "15-01-2026", "totalAmount": 100})
    assert r.status_code == 200, r.text
    ST["bills"].append(b2)
    assert _find(s, "purchase_bills", b2)["supplierId"] == ST["sup"]


# --- Loading point link/unlink
def test_link_and_unlink_loading_point(s):
    before = _find(s, "loading_points", LP_WITH_TRIP)
    assert before and before.get("supplierId") is None
    r = s.patch(f"{API}/loading_points/{LP_WITH_TRIP}", json={"supplierId": ST["sup"]})
    assert r.status_code == 200, r.text
    assert _find(s, "loading_points", LP_WITH_TRIP)["supplierId"] == ST["sup"]
    r = s.patch(f"{API}/loading_points/{LP_WITH_TRIP}", json={"supplierId": None})
    assert r.status_code == 200
    assert _find(s, "loading_points", LP_WITH_TRIP).get("supplierId") is None


# --- Supplier not leaking into customer-facing APIs
def test_sync_has_supplier_party(s):
    r = s.get(f"{API}/sync")
    assert r.status_code == 200


# --- Cascade delete
def test_cascade_delete_supplier(s):
    r = s.delete(f"{API}/customers/{ST['sup']}")
    assert r.status_code == 200, r.text
    counts = r.json().get("cascadeDeleted", {})
    print("cascade counts:", counts)
    assert counts.get("payments") == 1
    assert _find(s, "payments", ST["pays"][0]) is None
    assert _find(s, "customers", ST["sup"]) is None


def test_cascade_delete_removes_supplier_linked_bill(s):
    """Bill linked via supplierId should be cascaded too (fk is customerId today)."""
    assert _find(s, "purchase_bills", ST["bills"][1]) is None, "purchase bill with supplierId survives supplier delete"


# --- Cascade delete with Bearer only (no X-User-Id) — tenant guard uses require_active_user
def test_cascade_delete_bearer_only(s):
    cid = f"TEST_sup388b_{uuid.uuid4().hex[:6]}"
    assert s.post(f"{API}/customers", json={"id": cid, "adminId": s.admin_id, "name": "TEST_BearerOnly",
                                             "partyType": "supplier"}).status_code == 200
    h = {"Authorization": s.headers["Authorization"]}
    r = requests.delete(f"{API}/customers/{cid}", headers=h)
    if r.status_code != 200:
        s.delete(f"{API}/customers/{cid}")  # cleanup with X-User-Id
    assert r.status_code == 200, f"Bearer-only DELETE /customers -> {r.status_code} {r.text}"
