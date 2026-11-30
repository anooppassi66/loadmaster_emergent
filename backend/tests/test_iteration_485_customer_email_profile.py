# Iter 485: Customer Profile page — Customer.email field persistence (create / patch / clear) + sites by customerId
import os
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
    return {"H": {"Authorization": f"Bearer {tok}"}, "user": d.get("user", d)}


def _get(admin, coll, oid):
    r = requests.get(f"{API}/{coll}", headers=admin["H"])
    assert r.status_code == 200, r.text
    j = r.json()
    items = j if isinstance(j, list) else j.get("items", [])
    return next((x for x in items if x.get("id") == oid), None)


@pytest.fixture(scope="module")
def admin():
    a = _signin("6363636363", "2288")
    if not a:
        pytest.skip("admin login failed")
    return a


class TestCustomerEmail:
    cid = None
    cid2 = None
    sid = None

    def test_create_with_email(self, admin):
        body = {"name": "TEST_Prof485", "phone": "9876500485", "email": "test485@example.com",
                "customerType": "gst", "gstin": "36AABCU9603R1ZM", "creditDays": 45,
                "adminId": admin["user"]["id"]}
        r = requests.post(f"{API}/customers", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        TestCustomerEmail.cid = d["id"]
        assert d["email"] == "test485@example.com"
        assert d["creditDays"] == 45
        assert "_id" not in d

    def test_get_email_persisted(self, admin):
        d = _get(admin, "customers", self.cid)
        assert d and d["email"] == "test485@example.com"

    def test_patch_email(self, admin):
        r = requests.patch(f"{API}/customers/{self.cid}", json={"email": "new485@example.com"}, headers=admin["H"])
        assert r.status_code == 200, r.text
        assert _get(admin, "customers", self.cid)["email"] == "new485@example.com"

    def test_clear_email(self, admin):
        r = requests.patch(f"{API}/customers/{self.cid}", json={"email": ""}, headers=admin["H"])
        assert r.status_code == 200, r.text
        assert _get(admin, "customers", self.cid)["email"] == ""

    def test_create_without_email_defaults_empty(self, admin):
        r = requests.post(f"{API}/customers", json={"name": "TEST_Prof485b", "adminId": admin["user"]["id"]}, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        TestCustomerEmail.cid2 = d["id"]
        assert d.get("email", "") == ""

    def test_invalid_email_server_side(self, admin):
        # Informational: backend has no email validation (frontend validates)
        r = requests.patch(f"{API}/customers/{self.cid2}", json={"email": "not-an-email"}, headers=admin["H"])
        print("invalid email patch ->", r.status_code)
        assert r.status_code in (200, 400, 422)

    def test_site_for_customer(self, admin):
        r = requests.post(f"{API}/sites", json={"name": "TEST_Site485", "location": "KPHB", "customerId": self.cid,
                                                "adminId": admin["user"]["id"]}, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        TestCustomerEmail.sid = r.json()["id"]
        s = _get(admin, "sites", self.sid)
        assert s and s["customerId"] == self.cid

    def test_cleanup(self, admin):
        if self.sid:
            assert requests.delete(f"{API}/sites/{self.sid}", headers=admin["H"]).status_code in (200, 204)
        for cid in (self.cid, self.cid2):
            if cid:
                r = requests.delete(f"{API}/customers/{cid}", headers=admin["H"])
                assert r.status_code in (200, 204), r.text
