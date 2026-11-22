"""Iteration 387 — Suppliers Phase 1 (data structure only) regression.

Covers: Customer.partyType, Payment.direction, PurchaseBill.supplierId,
LoadingPoint.supplierId accepted/returned; legacy rows unaffected; /api/sync.
All created rows are TEST_ prefixed and deleted by id at teardown.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CREATED = {"customers": [], "payments": [], "purchase_bills": [], "loading_points": []}


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    r = sess.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    d = r.json()
    sess.headers["Authorization"] = f"Bearer {d['sessionToken']}"
    sess.admin_id = d["id"]
    yield sess
    # teardown: delete only what we created, by id
    for pid in CREATED["payments"]:
        sess.delete(f"{API}/payments/{pid}")
    for bid in CREATED["purchase_bills"]:
        sess.delete(f"{API}/purchase_bills/{bid}")
    for lid in CREATED["loading_points"]:
        sess.delete(f"{API}/loading_points/{lid}")
    for cid in CREATED["customers"]:
        sess.delete(f"{API}/customers/{cid}")


def _find(s, coll, oid):
    rows = s.get(f"{API}/{coll}").json()
    return next((r for r in rows if r.get("id") == oid), None)


# --- Auth
def test_login_token(s):
    assert s.headers["Authorization"].startswith("Bearer ")


# --- Customers
def test_list_customers_legacy_ok(s):
    r = s.get(f"{API}/customers")
    assert r.status_code == 200
    rows = r.json()
    assert isinstance(rows, list) and len(rows) > 0
    assert all("_id" not in x for x in rows)
    # legacy rows: partyType missing/None (= customer); none should be supplier yet
    real = [x for x in rows if not str(x.get("name", "")).startswith("TEST_")]
    assert all(x.get("partyType") in (None, "customer") for x in real)


def test_create_supplier_party_and_persist(s):
    cid = f"TEST_sup_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/customers", json={"id": cid, "adminId": s.admin_id, "name": "TEST_Supplier Party",
                                         "phone": "9000099991", "partyType": "supplier"})
    assert r.status_code == 200, r.text
    CREATED["customers"].append(cid)
    assert r.json()["partyType"] == "supplier"
    got = _find(s, "customers", cid)
    assert got and got["partyType"] == "supplier"


def test_create_customer_without_partytype(s):
    cid = f"TEST_cus_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/customers", json={"id": cid, "adminId": s.admin_id, "name": "TEST_Plain Customer"})
    assert r.status_code == 200, r.text
    CREATED["customers"].append(cid)
    got = _find(s, "customers", cid)
    assert got and got.get("partyType") is None


def test_update_customer_partytype(s):
    cid = CREATED["customers"][1]
    r = s.patch(f"{API}/customers/{cid}", json={"partyType": "customer", "address": "TEST_addr"})
    assert r.status_code == 200, r.text
    got = _find(s, "customers", cid)
    assert got["partyType"] == "customer" and got["address"] == "TEST_addr"


# --- Payments
def test_payment_direction_out_and_legacy(s):
    sup = CREATED["customers"][0]
    pid = f"TEST_pay_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/payments", json={"id": pid, "adminId": s.admin_id, "customerId": sup,
                                        "direction": "out", "date": "2026-01-10", "amount": 111})
    assert r.status_code == 200, r.text
    CREATED["payments"].append(pid)
    assert _find(s, "payments", pid)["direction"] == "out"
    pid2 = f"TEST_pay_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/payments", json={"id": pid2, "adminId": s.admin_id, "customerId": CREATED["customers"][1],
                                        "date": "2026-01-10", "amount": 222})
    assert r.status_code == 200, r.text
    CREATED["payments"].append(pid2)
    got = _find(s, "payments", pid2)
    assert got.get("direction") is None and got["amount"] == 222


def test_payment_update_direction(s):
    pid = CREATED["payments"][1]
    r = s.patch(f"{API}/payments/{pid}", json={"direction": "in", "amount": 333})
    assert r.status_code == 200, r.text
    got = _find(s, "payments", pid)
    assert got["direction"] == "in" and got["amount"] == 333


# --- Purchase bills
def test_purchase_bill_supplier_id(s):
    bid = f"TEST_pb_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/purchase_bills", json={"id": bid, "adminId": s.admin_id, "supplierId": CREATED["customers"][0],
                                              "sellerName": "TEST_Seller", "invoiceNo": "TEST-1",
                                              "invoiceDate": "2026-01-10", "totalAmount": 500})
    assert r.status_code == 200, r.text
    CREATED["purchase_bills"].append(bid)
    got = _find(s, "purchase_bills", bid)
    assert got["supplierId"] == CREATED["customers"][0] and got["sellerName"] == "TEST_Seller"
    r = s.patch(f"{API}/purchase_bills/{bid}", json={"supplierId": None, "note": "TEST_n"})
    assert r.status_code == 200
    got = _find(s, "purchase_bills", bid)
    assert got.get("supplierId") is None and got["note"] == "TEST_n"


# --- Loading points
def test_loading_point_supplier_id(s):
    lid = f"TEST_lp_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/loading_points", json={"id": lid, "adminId": s.admin_id, "name": "TEST_LP",
                                              "supplierId": CREATED["customers"][0]})
    assert r.status_code == 200, r.text
    CREATED["loading_points"].append(lid)
    assert _find(s, "loading_points", lid)["supplierId"] == CREATED["customers"][0]
    lid2 = f"TEST_lp_{uuid.uuid4().hex[:8]}"
    r = s.post(f"{API}/loading_points", json={"id": lid2, "adminId": s.admin_id, "name": "TEST_LP2"})
    assert r.status_code == 200
    CREATED["loading_points"].append(lid2)
    assert _find(s, "loading_points", lid2).get("supplierId") is None


def test_legacy_lists_ok(s):
    for coll in ("payments", "purchase_bills", "loading_points", "trips"):
        r = s.get(f"{API}/{coll}")
        assert r.status_code == 200, coll
        assert isinstance(r.json(), list)


# --- Sync
def test_sync_returns_new_fields(s):
    r = s.get(f"{API}/sync")
    assert r.status_code == 200, r.text
    d = r.json()
    for k in ("customers", "payments", "trips"):
        assert k in d, f"missing {k} in sync keys {list(d.keys())}"
    sup = next((c for c in d["customers"] if c.get("id") == CREATED["customers"][0]), None)
    assert sup and sup["partyType"] == "supplier"
    pay = next((p for p in d["payments"] if p.get("id") == CREATED["payments"][0]), None)
    assert pay and pay["direction"] == "out"


def test_sync_requires_auth():
    r = requests.get(f"{API}/sync")
    assert r.status_code == 401
