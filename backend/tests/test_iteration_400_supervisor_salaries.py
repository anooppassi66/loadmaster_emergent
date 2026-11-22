# Iter 400: Supervisor page backend — supervisor_salaries CRUD, /api/sync, PATCH users monthlySalary
import os
import random
import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"


@pytest.fixture(scope="module")
def admin():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
    if r.status_code != 200:
        pytest.skip(f"admin login failed {r.status_code}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    return {"H": {"Authorization": f"Bearer {tok}"}, "user": d.get("user", d)}


@pytest.fixture(scope="module")
def sup(admin):
    phone = "9" + str(random.randint(100000000, 999999999))
    r = requests.post(f"{API}/users", json={"name": "TEST_Sup400", "phone": phone, "pin": "5432",
                                            "role": "supervisor", "createdBy": admin["user"]["id"]}, headers=admin["H"])
    assert r.status_code in (200, 201), r.text
    s = r.json()
    yield s
    requests.delete(f"{API}/users/{s['id']}", headers=admin["H"])


# Users: monthlySalary persists via PATCH
class TestMonthlySalary:
    def test_patch_monthly_salary(self, admin, sup):
        r = requests.patch(f"{API}/users/{sup['id']}", json={"monthlySalary": 30000}, headers=admin["H"])
        assert r.status_code == 200, r.text
        g = requests.get(f"{API}/users", headers=admin["H"])
        assert g.status_code == 200
        lst = g.json() if isinstance(g.json(), list) else g.json().get("users", [])
        me = next((u for u in lst if u["id"] == sup["id"]), None)
        assert me is not None
        assert me.get("monthlySalary") == 30000

    def test_sync_user_has_monthly_salary(self, admin, sup):
        r = requests.get(f"{API}/sync", headers=admin["H"])
        assert r.status_code == 200
        users = r.json().get("users", [])
        me = next((u for u in users if u["id"] == sup["id"]), None)
        assert me is not None and me.get("monthlySalary") == 30000


# supervisor_salaries CRUD + sync
class TestSupervisorSalaries:
    created = {}

    def test_create(self, admin, sup):
        body = {"adminId": admin["user"]["id"], "supervisorId": sup["id"], "month": "2026-01", "amount": 12000, "advanceDeducted": 500,
                "date": "2026-01-15", "method": "Cash", "note": "TEST_pay"}
        r = requests.post(f"{API}/supervisor_salaries", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        assert d["amount"] == 12000 and d["advanceDeducted"] == 500
        assert d.get("adminId") == admin["user"]["id"]
        assert "_id" not in d
        TestSupervisorSalaries.created["id"] = d["id"]

    def test_list(self, admin, sup):
        r = requests.get(f"{API}/supervisor_salaries", headers=admin["H"])
        assert r.status_code == 200
        row = next((x for x in r.json() if x["id"] == TestSupervisorSalaries.created["id"]), None)
        assert row and row["month"] == "2026-01" and row["supervisorId"] == sup["id"]

    def test_sync_includes(self, admin):
        r = requests.get(f"{API}/sync", headers=admin["H"])
        assert r.status_code == 200
        ss = r.json().get("supervisor_salaries")
        assert isinstance(ss, list)
        assert any(x["id"] == TestSupervisorSalaries.created["id"] for x in ss)

    def test_cross_tenant_hidden(self, sup):
        # Task admin (other tenant) must not see Ravi's salary rows
        r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288"})
        if r.status_code != 200:
            pytest.skip("other admin login failed")
        tok = r.json().get("token") or r.json().get("sessionToken")
        g = requests.get(f"{API}/supervisor_salaries", headers={"Authorization": f"Bearer {tok}"})
        assert g.status_code == 200
        assert not any(x["id"] == TestSupervisorSalaries.created["id"] for x in g.json())

    def test_unauth(self):
        r = requests.get(f"{API}/supervisor_salaries")
        assert r.status_code in (401, 403)

    def test_missing_field_422(self, admin, sup):
        r = requests.post(f"{API}/supervisor_salaries", json={"supervisorId": sup["id"], "amount": 1}, headers=admin["H"])
        assert r.status_code == 422

    def test_delete(self, admin):
        sid = TestSupervisorSalaries.created["id"]
        r = requests.delete(f"{API}/supervisor_salaries/{sid}", headers=admin["H"])
        assert r.status_code in (200, 204), r.text
        g = requests.get(f"{API}/supervisor_salaries", headers=admin["H"])
        assert not any(x["id"] == sid for x in g.json())
