# Iter 423: Notes feature — /api/sites & /api/bank_accounts CRUD, sync, role guards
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
    # Frontend sends X-User-Id (api.ts) alongside the Bearer token
    return {"H": {"Authorization": f"Bearer {tok}", "X-User-Id": u.get("id")}, "user": u}


@pytest.fixture(scope="module")
def admin():
    a = _signin("9666505054", "2288")
    if not a:
        pytest.skip("admin login failed")
    return a


@pytest.fixture(scope="module")
def sup(admin):
    phone = "9" + str(random.randint(100000000, 999999999))
    pin = "5432"
    r = requests.post(f"{API}/users", json={"name": "TEST_Sup423", "phone": phone, "pin": pin,
                                            "role": "supervisor", "createdBy": admin["user"]["id"]}, headers=admin["H"])
    assert r.status_code in (200, 201), r.text
    s = r.json()
    sess = _signin(phone, pin)
    yield {"user": s, "sess": sess}
    requests.delete(f"{API}/users/{s['id']}", headers=admin["H"])


# Sites CRUD (admin)
class TestSites:
    sid = None

    def test_create_site(self, admin):
        body = {"name": "TEST_Site423", "builderName": "TEST_Builder", "builderPhone": "9876543210",
                "location": "Hyderabad", "notes": "gate 2", "adminId": admin["user"]["id"]}
        r = requests.post(f"{API}/sites", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        assert d["name"] == "TEST_Site423" and d["builderPhone"] == "9876543210"
        TestSites.sid = d["id"]

    def test_list_contains_site(self, admin):
        rows = requests.get(f"{API}/sites", headers=admin["H"]).json()
        assert any(x["id"] == TestSites.sid for x in rows)
        assert all("_id" not in x for x in rows)

    def test_update_site(self, admin):
        r = requests.patch(f"{API}/sites/{TestSites.sid}", json={"builderName": "TEST_B2"}, headers=admin["H"])
        assert r.status_code == 200, r.text
        rows = requests.get(f"{API}/sites", headers=admin["H"]).json()
        assert next(x for x in rows if x["id"] == TestSites.sid)["builderName"] == "TEST_B2"

    def test_empty_name_rejected(self, admin):
        r = requests.post(f"{API}/sites", json={"name": "", "adminId": admin["user"]["id"]}, headers=admin["H"])
        assert r.status_code == 422

    def test_sync_has_site(self, admin):
        d = requests.get(f"{API}/sync", headers=admin["H"]).json()
        assert any(x["id"] == TestSites.sid for x in d.get("sites", []))

    def test_supervisor_sees_and_creates_site(self, admin, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = sup["sess"]["H"]
        d = requests.get(f"{API}/sync", headers=H).json()
        assert any(x["id"] == TestSites.sid for x in d.get("sites", []))
        r = requests.post(f"{API}/sites", json={"name": "TEST_SupSite", "adminId": admin["user"]["id"]}, headers=H)
        assert r.status_code in (200, 201), r.text
        sid2 = r.json()["id"]
        rows = requests.get(f"{API}/sites", headers=admin["H"]).json()
        assert any(x["id"] == sid2 for x in rows)
        requests.delete(f"{API}/sites/{sid2}", headers=admin["H"])

    def test_delete_site(self, admin):
        r = requests.delete(f"{API}/sites/{TestSites.sid}", headers=admin["H"])
        assert r.status_code in (200, 204), r.text
        rows = requests.get(f"{API}/sites", headers=admin["H"]).json()
        assert not any(x["id"] == TestSites.sid for x in rows)


# Bank accounts CRUD + role guards
class TestBanks:
    bid = None

    def test_create_bank(self, admin):
        body = {"bankName": "TEST_SBI", "accountNumber": "123456789012", "ifsc": "SBIN0001234",
                "holderName": "TEST_H", "isPrimary": False, "adminId": admin["user"]["id"]}
        r = requests.post(f"{API}/bank_accounts", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        TestBanks.bid = r.json()["id"]
        rows = requests.get(f"{API}/bank_accounts", headers=admin["H"]).json()
        assert any(x["id"] == TestBanks.bid and x["accountNumber"] == "123456789012" for x in rows)

    def test_admin_sync_has_bank(self, admin):
        d = requests.get(f"{API}/sync", headers=admin["H"]).json()
        assert any(x["id"] == TestBanks.bid for x in d.get("bank_accounts", []))

    def test_sup_sync_empty_banks(self, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        d = requests.get(f"{API}/sync", headers=sup["sess"]["H"]).json()
        assert d.get("bank_accounts") == []
        assert requests.get(f"{API}/bank_accounts", headers=sup["sess"]["H"]).json() == []

    def test_sup_create_403(self, admin, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_X", "accountNumber": "99999999",
                                                        "adminId": admin["user"]["id"]}, headers=sup["sess"]["H"])
        assert r.status_code == 403

    def test_sup_update_delete_403(self, sup):
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = sup["sess"]["H"]
        assert requests.patch(f"{API}/bank_accounts/{TestBanks.bid}", json={"bankName": "HACK"}, headers=H).status_code == 403
        assert requests.delete(f"{API}/bank_accounts/{TestBanks.bid}", headers=H).status_code == 403

    def test_sup_spoofed_actor_header_403(self, admin, sup):
        # Supervisor session + X-User-Id spoofed to admin id must still be 403
        if not sup["sess"]:
            pytest.skip("sup login failed")
        H = dict(sup["sess"]["H"]); H["X-User-Id"] = admin["user"]["id"]
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_Spoof", "accountNumber": "99999999",
                                                        "adminId": admin["user"]["id"]}, headers=H)
        if r.status_code in (200, 201):
            requests.delete(f"{API}/bank_accounts/{r.json()['id']}", headers=admin["H"])
        assert r.status_code == 403, f"spoofed X-User-Id bypassed guard: {r.status_code}"

    def test_bank_validation(self, admin):
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "", "accountNumber": "12",
                                                        "adminId": admin["user"]["id"]}, headers=admin["H"])
        assert r.status_code == 422

    def test_delete_bank(self, admin):
        r = requests.delete(f"{API}/bank_accounts/{TestBanks.bid}", headers=admin["H"])
        assert r.status_code in (200, 204)
        rows = requests.get(f"{API}/bank_accounts", headers=admin["H"]).json()
        assert not any(x["id"] == TestBanks.bid for x in rows)


# Cross-tenant: other admin must not see Ravi's sites
class TestTenant:
    def test_other_tenant_isolated(self, admin):
        other = _signin("6363636363", "2288")
        if not other:
            pytest.skip("other admin login failed")
        r = requests.post(f"{API}/sites", json={"name": "TEST_Iso", "adminId": admin["user"]["id"]}, headers=admin["H"])
        sid = r.json()["id"]
        try:
            rows = requests.get(f"{API}/sites", headers=other["H"]).json()
            assert not any(x["id"] == sid for x in rows)
            p = requests.patch(f"{API}/sites/{sid}", json={"name": "HACK"}, headers=other["H"])
            assert p.status_code in (403, 404), f"cross-tenant patch returned {p.status_code}"
        finally:
            requests.delete(f"{API}/sites/{sid}", headers=admin["H"])
