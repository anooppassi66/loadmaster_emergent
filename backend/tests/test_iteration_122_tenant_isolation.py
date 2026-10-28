# Iteration 122: tenant isolation on make_crud GET lists + /sync, malformed receipt auto-assign
import os
import random
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_BACKEND_URL=") or line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break
API = f"{BASE_URL}/api"

SA_PHONE, SA_PIN = "9666888937", "1111"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
TRUSTED_DEVICE = "e2e-test-device-1"
LISTS = ["customers", "trips", "payments", "quotes", "materials", "vehicles", "drivers",
         "expenses", "loading_points", "system_notifications", "purchase_bills",
         "attendances", "driver_bhattas", "supervisor_ledger"]


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def ravi():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d.get("sessionToken")
    return d


@pytest.fixture(scope="module")
def sa():
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    assert r.status_code == 200, r.text
    d = r.json()
    if not d.get("sessionToken"):
        pytest.skip("SA token not issued")
    return d


def _uid(d):
    return (d.get("user") or d).get("id")


@pytest.fixture(scope="module")
def supervisor(ravi):
    tok = ravi["sessionToken"]
    phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
    r = requests.post(f"{API}/users", headers=_auth(tok), json={
        "name": "TEST_Sup122", "phone": phone, "pin": "4455", "role": "supervisor",
        "createdBy": _uid(ravi)}, timeout=20)
    assert r.status_code in (200, 201), r.text
    sup = r.json()
    s = _signin(phone, "4455")
    assert s.status_code == 200, s.text
    yield {"user": sup, "session": s.json()}
    requests.delete(f"{API}/users/{sup['id']}", headers=_auth(tok), timeout=20)


# --- unauthenticated access is rejected ---
@pytest.mark.parametrize("name", LISTS)
def test_list_requires_auth(name):
    r = requests.get(f"{API}/{name}", timeout=20)
    assert r.status_code == 401, f"{name}: {r.status_code}"


def test_list_bad_token_401():
    r = requests.get(f"{API}/customers", headers=_auth("bogus-token"), timeout=20)
    assert r.status_code == 401


def test_sync_requires_auth():
    assert requests.get(f"{API}/sync", timeout=20).status_code == 401
    assert requests.get(f"{API}/sync", headers=_auth("bogus"), timeout=20).status_code == 401


# --- Ravi sees only his own tenant ---
@pytest.mark.parametrize("name", LISTS)
def test_ravi_lists_scoped(ravi, name):
    r = requests.get(f"{API}/{name}", headers=_auth(ravi["sessionToken"]), timeout=30)
    assert r.status_code == 200, r.text
    rows = r.json()
    rid = _uid(ravi)
    bad = [x.get("id") for x in rows if x.get("adminId") != rid]
    assert not bad, f"{name} leaked foreign rows: {bad[:5]}"


def test_ravi_sync_scoped(ravi):
    r = requests.get(f"{API}/sync", headers=_auth(ravi["sessionToken"]), timeout=60)
    assert r.status_code == 200
    d = r.json()
    rid = _uid(ravi)
    assert len(d["customers"]) > 0
    for k, v in d.items():
        if k in ("serverTime", "users"):
            continue
        bad = [x.get("id") for x in v if x.get("adminId") != rid]
        assert not bad, f"sync {k} leaked {bad[:5]}"


def test_sa_sees_all_tenants(sa):
    r = requests.get(f"{API}/customers", headers=_auth(sa["sessionToken"]), timeout=30)
    assert r.status_code == 200
    admins = {x.get("adminId") for x in r.json()}
    assert len(admins) >= 2, f"SA should see multiple tenants: {admins}"
    s = requests.get(f"{API}/sync", headers=_auth(sa["sessionToken"]), timeout=60).json()
    assert len({x.get("adminId") for x in s["customers"]}) >= 2


def test_supervisor_sees_admin_rows(ravi, supervisor):
    tok = supervisor["session"]["sessionToken"]
    r = requests.get(f"{API}/customers", headers=_auth(tok), timeout=30)
    assert r.status_code == 200
    rows = r.json()
    ravi_rows = requests.get(f"{API}/customers", headers=_auth(ravi["sessionToken"]), timeout=30).json()
    assert {x["id"] for x in rows} == {x["id"] for x in ravi_rows}
    s = requests.get(f"{API}/sync", headers=_auth(tok), timeout=60).json()
    assert all(x.get("adminId") == _uid(ravi) for x in s["trips"])


# --- malformed receipt no is auto-assigned ---
def test_malformed_receipt_autoassigned(ravi):
    tok = ravi["sessionToken"]
    rid = _uid(ravi)
    c = requests.post(f"{API}/customers", headers=_auth(tok), json={
        "name": "TEST_Cust122", "phone": "9000012122", "adminId": rid}, timeout=20)
    assert c.status_code in (200, 201), c.text
    cid = c.json()["id"]
    pid = None
    try:
        p = requests.post(f"{API}/payments", headers=_auth(tok), json={
            "customerId": cid, "amount": 10, "date": "2026-01-10", "mode": "cash",
            "receiptNo": "abc", "adminId": rid}, timeout=20)
        assert p.status_code in (200, 201), p.text
        pid = p.json()["id"]
        rec = p.json().get("receiptNo")
        assert rec and rec.startswith("#") and rec[1:].isdigit(), rec
        lst = requests.get(f"{API}/payments", headers=_auth(tok), timeout=20).json()
        assert any(x["id"] == pid and x["receiptNo"] == rec for x in lst)
    finally:
        if pid:
            requests.delete(f"{API}/payments/{pid}", headers=_auth(tok), timeout=20)
        requests.delete(f"{API}/customers/{cid}", headers=_auth(tok), timeout=20)
    lst = requests.get(f"{API}/customers", headers=_auth(tok), timeout=20).json()
    assert not any(x["id"] == cid for x in lst)
