"""Iteration 406 — Supplier purchase redesign: qty / unit / rate / note(description) / photo
on /api/supplier_purchases (create, list, patch, delete). Admin Ravi. TEST_ data deleted by id.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
ST = {"sp": [], "sup": []}
PNG = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8"
       "z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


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
    for p in ST["sp"]:
        sess.delete(f"{API}/supplier_purchases/{p}")
    for c in ST["sup"]:
        sess.delete(f"{API}/customers/{c}")


def _find(s, oid):
    return next((r for r in s.get(f"{API}/supplier_purchases").json() if r.get("id") == oid), None)


# --- Supplier setup
def test_create_supplier(s):
    sid = "TEST_sup_" + uuid.uuid4().hex[:8]
    r = s.post(f"{API}/customers", json={"id": sid, "adminId": s.admin_id, "name": "TEST_Supplier406",
                                         "phone": "9000040600", "partyType": "supplier", "openingBalance": 0})
    assert r.status_code in (200, 201), r.text
    ST["sup"].append(sid)
    ST["sid"] = sid


# --- Purchase with qty/unit/rate/note/photo persists
def test_create_purchase_qty_rate_photo(s):
    pid = "TEST_sp_" + uuid.uuid4().hex[:8]
    ST["sp"].append(pid)
    ST["pid"] = pid
    r = s.post(f"{API}/supplier_purchases", json={
        "id": pid, "adminId": s.admin_id, "supplierId": ST["sid"], "amount": 12000, "qty": 10,
        "unit": "Ton", "rate": 1200, "date": "2026-01-15T10:00:00.000Z", "note": "TEST_ 20mm metal", "photo": PNG})
    assert r.status_code in (200, 201), r.text
    got = _find(s, pid)
    assert got, "purchase not listed"
    assert got["qty"] == 10 and got["unit"] == "Ton" and got["rate"] == 1200 and got["amount"] == 12000
    assert got["note"] == "TEST_ 20mm metal" and got["photo"] == PNG
    assert "_id" not in got


# --- Patch qty/rate/unit/note persists
def test_update_purchase(s):
    r = s.patch(f"{API}/supplier_purchases/{ST['pid']}", json={"qty": 5, "rate": 1500, "unit": "CFT",
                                                                "amount": 7500, "note": "TEST_ upd"})
    assert r.status_code == 200, r.text
    got = _find(s, ST["pid"])
    assert got["qty"] == 5 and got["rate"] == 1500 and got["unit"] == "CFT" and got["amount"] == 7500
    assert got["note"] == "TEST_ upd" and got["photo"] == PNG


# --- Clearing qty/rate/unit/photo with null (switch to manual amount)
def test_update_clear_to_manual(s):
    r = s.patch(f"{API}/supplier_purchases/{ST['pid']}", json={"qty": None, "rate": None, "unit": None,
                                                                "photo": None, "amount": 3000})
    assert r.status_code == 200, r.text
    got = _find(s, ST["pid"])
    assert got["amount"] == 3000
    assert not got.get("qty") and not got.get("rate") and not got.get("unit") and not got.get("photo")


# --- Manual-amount purchase (no qty/rate/photo)
def test_create_manual_purchase(s):
    pid = "TEST_sp_" + uuid.uuid4().hex[:8]
    ST["sp"].append(pid)
    r = s.post(f"{API}/supplier_purchases", json={"id": pid, "adminId": s.admin_id, "supplierId": ST["sid"],
                                                   "amount": 4500, "date": "2026-01-15T10:00:00.000Z", "note": ""})
    assert r.status_code in (200, 201), r.text
    got = _find(s, pid)
    assert got and got["amount"] == 4500 and got.get("qty") is None and got.get("photo") is None


# --- Validation: amount must be > 0
def test_zero_amount_rejected(s):
    r = s.post(f"{API}/supplier_purchases", json={"id": "TEST_sp_bad" + uuid.uuid4().hex[:6], "adminId": s.admin_id,
                                                   "supplierId": ST["sid"], "amount": 0, "date": "2026-01-15"})
    assert r.status_code in (400, 422), r.text


# --- Delete -> gone
def test_delete_purchase(s):
    pid = ST["sp"][0]
    r = s.delete(f"{API}/supplier_purchases/{pid}")
    assert r.status_code in (200, 204), r.text
    assert _find(s, pid) is None
