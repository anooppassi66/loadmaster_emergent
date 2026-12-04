"""Iteration 523 — Supplier purchase flow: Trip.purchaseSupplierId / purchasePaidAmount /
purchasePaidMode / purchasePaidAt and Payment.supplierPurchaseId persist via API.
Admin Task (6363636363). All TEST_ data deleted by id in teardown.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ST = {"sp": [], "sup": [], "pay": [], "trip": []}


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    r = sess.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    d = r.json()
    sess.headers["Authorization"] = f"Bearer {d['sessionToken']}"
    sess.admin_id = d.get("adminId") or d["id"]
    yield sess
    for p in ST["pay"]:
        sess.delete(f"{API}/payments/{p}")
    for p in ST["sp"]:
        sess.delete(f"{API}/supplier_purchases/{p}")
    for t in ST["trip"]:
        sess.delete(f"{API}/trips/{t}")
    for c in ST["sup"]:
        sess.delete(f"{API}/customers/{c}")


def _find(s, coll, oid):
    r = s.get(f"{API}/{coll}")
    assert r.status_code == 200, r.text
    return next((x for x in r.json() if x.get("id") == oid), None)


# --- Supplier setup
def test_create_supplier(s):
    sid = "TEST_sup523_" + uuid.uuid4().hex[:6]
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": s.admin_id, "name": "TEST_Supplier523",
                                         "phone": "9000052300", "partyType": "supplier", "openingBalance": 0})
    assert r.status_code in (200, 201), r.text
    ST["sup"].append(sid)
    ST["sid"] = sid


# --- Manual purchase + linked payment (supplierPurchaseId) persists
def test_purchase_with_linked_payment(s):
    pid = "TEST_sp523_" + uuid.uuid4().hex[:6]
    r = s.post(f"{API}/supplier_purchases", json={"id": pid, "adminId": s.admin_id, "supplierId": ST["sid"],
                                                  "amount": 800, "qty": None, "rate": None,
                                                  "date": "2026-12-10T10:00:00.000Z", "note": "TEST_"})
    assert r.status_code in (200, 201), r.text
    ST["sp"].append(pid)
    payid = "TEST_pay523_" + uuid.uuid4().hex[:6]
    r = s.post(f"{API}/payments", json={"id": payid, "adminId": s.admin_id, "customerId": ST["sid"],
                                        "direction": "out", "date": "2026-12-10T10:00:00.000Z", "amount": 300,
                                        "method": "Cash", "note": "Paid with purchase", "supplierPurchaseId": pid})
    assert r.status_code in (200, 201), r.text
    ST["pay"].append(payid)
    got = _find(s, "payments", payid)
    assert got, "payment not listed"
    assert got["supplierPurchaseId"] == pid and got["amount"] == 300 and got["direction"] == "out"
    assert "_id" not in got
    ST["pid"], ST["payid"] = pid, payid


def test_delete_purchase_and_linked_payment(s):
    assert s.delete(f"{API}/supplier_purchases/{ST['pid']}").status_code in (200, 204)
    assert s.delete(f"{API}/payments/{ST['payid']}").status_code in (200, 204)
    assert _find(s, "supplier_purchases", ST["pid"]) is None
    assert _find(s, "payments", ST["payid"]) is None


# --- Trip purchase supplier + paid fields persist and update
def test_trip_purchase_supplier_fields(s):
    tid = "TEST_trip523_" + uuid.uuid4().hex[:6]
    body = {"id": tid, "adminId": s.admin_id, "date": "2026-12-10T10:00:00.000Z", "status": "completed",
            "customerId": "TEST_cust523_none", "materialId": "TEST_mat523_none", "customerName": "TEST_Cust523", "materialName": "TEST_Sand", "quantity": 10, "rate": 300,
            "purchaseQuantity": 10, "purchaseRate": 200, "purchaseSupplierId": ST["sid"],
            "purchasePaidAmount": 1000, "purchasePaidMode": "PhonePe", "purchasePaidAt": "2026-12-10T10:00:00.000Z",
            "paymentSource": "admin_paid"}
    r = s.post(f"{API}/trips", json=body)
    assert r.status_code in (200, 201), r.text
    ST["trip"].append(tid)
    got = _find(s, "trips", tid)
    assert got, "trip not listed"
    assert got["purchaseSupplierId"] == ST["sid"]
    assert got["purchasePaidAmount"] == 1000 and got["purchasePaidMode"] == "PhonePe"
    assert got["purchasePaidAt"].startswith("2026-12-10")
    ST["tid"] = tid


def test_trip_paid_update_full(s):
    r = s.patch(f"{API}/trips/{ST['tid']}", json={"purchasePaidAmount": 2000, "purchasePaidMode": "Cash"})
    assert r.status_code == 200, r.text
    got = _find(s, "trips", ST["tid"])
    assert got["purchasePaidAmount"] == 2000 and got["purchasePaidMode"] == "Cash"


def test_trip_paid_clear(s):
    r = s.patch(f"{API}/trips/{ST['tid']}", json={"purchasePaidAmount": None, "purchasePaidMode": None})
    assert r.status_code == 200, r.text
    got = _find(s, "trips", ST["tid"])
    assert not got.get("purchasePaidAmount") and not got.get("purchasePaidMode")
