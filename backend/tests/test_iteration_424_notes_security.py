# Iter 424: Notes security retest — session-based bank_accounts guard, tenant ownership, regression trips/payments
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
    tok = d.get("token") or d.get("sessionToken")
    u = d.get("user", d)
    return {"H": {"Authorization": f"Bearer {tok}", "X-User-Id": u.get("id")},
            "B": {"Authorization": f"Bearer {tok}"}, "user": u}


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
    r = requests.post(f"{API}/users", json={"name": "TEST_Sup424", "phone": phone, "pin": "5432",
                                            "role": "supervisor", "createdBy": ravi["user"]["id"]}, headers=ravi["H"])
    assert r.status_code in (200, 201), r.text
    s = r.json()
    yield {"user": s, "sess": _signin(phone, "5432")}
    requests.delete(f"{API}/users/{s['id']}", headers=ravi["H"])


@pytest.fixture(scope="module")
def ravi_site(ravi):
    r = requests.post(f"{API}/sites", json={"name": "TEST_Site424", "adminId": ravi["user"]["id"]}, headers=ravi["H"])
    assert r.status_code in (200, 201), r.text
    sid = r.json()["id"]
    yield sid
    requests.delete(f"{API}/sites/{sid}", headers=ravi["H"])


@pytest.fixture(scope="module")
def ravi_bank(ravi):
    r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_Bank424", "accountNumber": "424424424424",
                                                    "adminId": ravi["user"]["id"]}, headers=ravi["H"])
    assert r.status_code in (200, 201), r.text
    bid = r.json()["id"]
    yield bid
    requests.delete(f"{API}/bank_accounts/{bid}", headers=ravi["H"])


def _get(rows, oid):
    return next((x for x in rows if x["id"] == oid), None)


# Role guard from session
class TestBankRoleGuard:
    def test_spoofed_xuserid_supervisor_403(self, ravi, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = dict(sup["sess"]["H"]); H["X-User-Id"] = ravi["user"]["id"]
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_Spoof", "accountNumber": "99999999",
                                                        "adminId": ravi["user"]["id"]}, headers=H)
        if r.status_code in (200, 201):
            requests.delete(f"{API}/bank_accounts/{r.json()['id']}", headers=ravi["H"])
        assert r.status_code == 403, r.text

    def test_spoofed_patch_delete_403(self, ravi, sup, ravi_bank):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = dict(sup["sess"]["H"]); H["X-User-Id"] = ravi["user"]["id"]
        assert requests.patch(f"{API}/bank_accounts/{ravi_bank}", json={"bankName": "HACK"}, headers=H).status_code == 403
        assert requests.delete(f"{API}/bank_accounts/{ravi_bank}", headers=H).status_code == 403
        row = _get(requests.get(f"{API}/bank_accounts", headers=ravi["H"]).json(), ravi_bank)
        assert row and row["bankName"] == "TEST_Bank424"

    def test_admin_bearer_only_crud_200(self, ravi):
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_BearerOnly", "accountNumber": "11112222"},
                          headers=ravi["B"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        assert d["adminId"] == ravi["user"]["id"]
        p = requests.patch(f"{API}/bank_accounts/{d['id']}", json={"nickname": "TEST_nn"}, headers=ravi["B"])
        assert p.status_code == 200, p.text
        rows = requests.get(f"{API}/bank_accounts", headers=ravi["B"]).json()
        assert _get(rows, d["id"])["nickname"] == "TEST_nn"
        dl = requests.delete(f"{API}/bank_accounts/{d['id']}", headers=ravi["B"])
        assert dl.status_code == 200
        assert _get(requests.get(f"{API}/bank_accounts", headers=ravi["B"]).json(), d["id"]) is None


# Tenant ownership on update/delete
class TestCrossTenant:
    def test_site_patch_delete_404(self, ravi, task, ravi_site):
        assert requests.patch(f"{API}/sites/{ravi_site}", json={"name": "HACK"}, headers=task["H"]).status_code == 404
        assert requests.delete(f"{API}/sites/{ravi_site}", headers=task["H"]).status_code == 404
        row = _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), ravi_site)
        assert row and row["name"] == "TEST_Site424"

    def test_bank_patch_delete_404(self, ravi, task, ravi_bank):
        assert requests.patch(f"{API}/bank_accounts/{ravi_bank}", json={"bankName": "HACK"}, headers=task["H"]).status_code == 404
        assert requests.delete(f"{API}/bank_accounts/{ravi_bank}", headers=task["H"]).status_code == 404
        row = _get(requests.get(f"{API}/bank_accounts", headers=ravi["H"]).json(), ravi_bank)
        assert row and row["bankName"] == "TEST_Bank424"

    def test_create_with_existing_foreign_id_404(self, ravi, task, ravi_site):
        # Upsert-style POST re-using another tenant's id must not overwrite it
        r = requests.post(f"{API}/sites", json={"id": ravi_site, "name": "HACK"}, headers=task["H"])
        assert r.status_code == 404, r.status_code
        assert _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), ravi_site)["name"] == "TEST_Site424"

    def test_create_forces_adminid(self, ravi, task):
        r = requests.post(f"{API}/sites", json={"name": "TEST_Forced", "adminId": ravi["user"]["id"]}, headers=task["H"])
        assert r.status_code in (200, 201)
        d = r.json()
        try:
            assert d["adminId"] == task["user"]["id"]
            assert _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), d["id"]) is None
        finally:
            requests.delete(f"{API}/sites/{d['id']}", headers=task["H"])

    def test_update_cannot_move_tenant(self, ravi, task, ravi_site):
        p = requests.patch(f"{API}/sites/{ravi_site}", json={"adminId": task["user"]["id"], "notes": "TEST_n"}, headers=ravi["H"])
        assert p.status_code == 200
        row = _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), ravi_site)
        assert row["adminId"] == ravi["user"]["id"] and row["notes"] == "TEST_n"


# Supervisor sites regression
class TestSupervisorSites:
    def test_sup_crud_site(self, ravi, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = sup["sess"]["H"]
        r = requests.post(f"{API}/sites", json={"name": "TEST_SupSite424"}, headers=H)
        assert r.status_code in (200, 201), r.text
        sid = r.json()["id"]
        assert r.json()["adminId"] == ravi["user"]["id"]
        assert requests.patch(f"{API}/sites/{sid}", json={"builderName": "TEST_B"}, headers=H).status_code == 200
        assert _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), sid)["builderName"] == "TEST_B"
        assert requests.delete(f"{API}/sites/{sid}", headers=H).status_code == 200
        assert _get(requests.get(f"{API}/sites", headers=ravi["H"]).json(), sid) is None

    def test_sup_banks_empty(self, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        assert requests.get(f"{API}/bank_accounts", headers=sup["sess"]["H"]).json() == []


# Regression: other collections unaffected
class TestOtherCollections:
    def test_trip_payment_crud(self, ravi):
        H = ravi["H"]
        c = requests.post(f"{API}/customers", json={"name": "TEST_Cust424", "adminId": ravi["user"]["id"]}, headers=H)
        assert c.status_code in (200, 201), c.text
        cid = c.json()["id"]
        try:
            t = requests.post(f"{API}/trips", json={"customerId": cid, "date": "2026-01-15", "materialId": "TEST_mat424", "adminId": ravi["user"]["id"]}, headers=H)
            assert t.status_code in (200, 201), t.text
            tid = t.json()["id"]
            assert requests.patch(f"{API}/trips/{tid}", json={"notes": "TEST_tn"}, headers=H).status_code == 200
            p = requests.post(f"{API}/payments", json={"customerId": cid, "date": "2026-01-15", "amount": 10,
                                                       "adminId": ravi["user"]["id"]}, headers=H)
            assert p.status_code in (200, 201), p.text
            pid = p.json()["id"]
            assert requests.patch(f"{API}/payments/{pid}", json={"amount": 20}, headers=H).status_code == 200
            pay = _get(requests.get(f"{API}/payments", headers=H).json(), pid)
            assert pay and pay["amount"] == 20
            assert requests.delete(f"{API}/payments/{pid}", headers=H).status_code == 200
            assert requests.delete(f"{API}/trips/{tid}", headers=H).status_code == 200
        finally:
            requests.delete(f"{API}/customers/{cid}", headers=H)
