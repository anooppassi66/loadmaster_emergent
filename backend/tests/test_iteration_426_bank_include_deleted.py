# Iter 426: GET /api/bank_accounts?includeDeleted=1 (soft-deleted rows for admin; [] for supervisor; tenant-scoped)
import os
import random
import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"


def _signin(phone, pin):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        return None
    d = r.json()
    u = d.get("user", d)
    return {"H": {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}, "user": u}


@pytest.fixture(scope="module")
def ravi():
    a = _signin("9666505054", "2288")
    if not a:
        pytest.skip("Ravi login failed")
    return a


@pytest.fixture(scope="module")
def task():
    a = _signin("6363636363", "2288")
    if not a:
        pytest.skip("Task login failed")
    return a


@pytest.fixture(scope="module")
def sup(ravi):
    phone = "9" + str(random.randint(100000000, 999999999))
    r = requests.post(f"{API}/users", json={"name": "TEST_Sup426", "phone": phone, "pin": "5432",
                                            "role": "supervisor", "createdBy": ravi["user"]["id"]}, headers=ravi["H"])
    assert r.status_code in (200, 201), r.text
    s = r.json()
    yield {"user": s, "sess": _signin(phone, "5432")}
    requests.delete(f"{API}/users/{s['id']}", headers=ravi["H"])


@pytest.fixture(scope="module")
def deleted_bank(ravi):
    acc = "8" + str(random.randint(10**10, 10**11 - 1))
    r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_Del426", "accountNumber": acc, "isPrimary": False},
                      headers=ravi["H"])
    assert r.status_code in (200, 201), r.text
    bid = r.json()["id"]
    d = requests.delete(f"{API}/bank_accounts/{bid}", headers=ravi["H"])
    assert d.status_code in (200, 204), d.text
    return bid


class TestIncludeDeleted:
    def test_default_list_hides_deleted(self, ravi, deleted_bank):
        r = requests.get(f"{API}/bank_accounts", headers=ravi["H"])
        assert r.status_code == 200
        assert deleted_bank not in [x["id"] for x in r.json()]

    def test_include_deleted_returns_row(self, ravi, deleted_bank):
        r = requests.get(f"{API}/bank_accounts", params={"includeDeleted": 1}, headers=ravi["H"])
        assert r.status_code == 200
        row = next((x for x in r.json() if x["id"] == deleted_bank), None)
        assert row is not None and row.get("deleted") is True
        assert all("_id" not in x for x in r.json())

    def test_include_deleted_tenant_scoped(self, task, deleted_bank, ravi):
        r = requests.get(f"{API}/bank_accounts", params={"includeDeleted": 1}, headers=task["H"])
        assert r.status_code == 200
        ids = [x["id"] for x in r.json()]
        assert deleted_bank not in ids
        assert all(x.get("adminId") != ravi["user"]["id"] for x in r.json())

    def test_supervisor_gets_empty(self, sup, deleted_bank):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        r = requests.get(f"{API}/bank_accounts", params={"includeDeleted": 1}, headers=sup["sess"]["H"])
        assert r.status_code == 200 and r.json() == []

    def test_include_deleted_ignored_for_sites(self, ravi):
        s = requests.post(f"{API}/sites", json={"name": "TEST_Site426"}, headers=ravi["H"]).json()
        requests.delete(f"{API}/sites/{s['id']}", headers=ravi["H"])
        r = requests.get(f"{API}/sites", params={"includeDeleted": 1}, headers=ravi["H"])
        assert r.status_code == 200
        assert s["id"] not in [x["id"] for x in r.json()]

    def test_unauth_401(self):
        r = requests.get(f"{API}/bank_accounts", params={"includeDeleted": 1})
        assert r.status_code == 401
