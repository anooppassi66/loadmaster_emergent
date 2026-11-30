# Iter 484: Customer billing address (city/state/pincode), PIN lookup proxy, delivery sites (customerId/pincode)
import os
import pytest
import requests


def _get(admin, coll, oid):
    r = requests.get(f"{API}/{coll}", headers=admin["H"])
    assert r.status_code == 200, r.text
    items = r.json() if isinstance(r.json(), list) else r.json().get("items", [])
    return next((x for x in items if x.get("id") == oid), None)

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"


def _signin(phone, pin):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        return None
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    u = d.get("user", d)
    return {"H": {"Authorization": f"Bearer {tok}"}, "user": u}


@pytest.fixture(scope="module")
def admin():
    a = _signin("6363636363", "2288")
    if not a:
        pytest.skip("admin login failed")
    return a


# PIN code lookup
class TestPincode:
    def test_valid_pin(self, admin):
        r = requests.get(f"{API}/pincode/500072", headers=admin["H"], timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["state"] == "Telangana"
        assert d["city"]
        assert "district" in d
        print("PIN 500072 ->", d)

    def test_invalid_pin_400(self, admin):
        r = requests.get(f"{API}/pincode/12345", headers=admin["H"])
        assert r.status_code == 400

    def test_invalid_leading_zero_400(self, admin):
        r = requests.get(f"{API}/pincode/012345", headers=admin["H"])
        assert r.status_code == 400

    def test_no_session_401(self):
        r = requests.get(f"{API}/pincode/500072")
        assert r.status_code == 401

    def test_unknown_pin_404(self, admin):
        r = requests.get(f"{API}/pincode/999999", headers=admin["H"], timeout=20)
        print("999999 ->", r.status_code, r.text)
        assert r.status_code in (404, 503)


# Customer city/state/pincode + Site customerId/pincode persistence
class TestCustomerSite:
    cid = None
    sid = None

    def test_create_customer(self, admin):
        body = {"name": "TEST_Addr484", "phone": "9876500484", "address": "Plot 12, KPHB",
                "city": "Kukatpally", "state": "Telangana (36)", "pincode": "500072",
                "customerType": "non_gst", "adminId": admin["user"]["id"]}
        r = requests.post(f"{API}/customers", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        TestCustomerSite.cid = d["id"]
        assert d["city"] == "Kukatpally" and d["state"] == "Telangana (36)" and d["pincode"] == "500072"
        assert "_id" not in d

    def test_get_customer_persisted(self, admin):
        d = _get(admin, "customers", self.cid)
        assert d, "customer not in list"
        assert d["pincode"] == "500072" and d["city"] == "Kukatpally" and d["state"] == "Telangana (36)"

    def test_update_customer_clear_city(self, admin):
        body = {"city": "", "state": "Karnataka (29)"}
        r = requests.patch(f"{API}/customers/{self.cid}", json=body, headers=admin["H"])
        assert r.status_code == 200, r.text
        g = _get(admin, "customers", self.cid)
        assert g["city"] == "" and g["state"] == "Karnataka (29)" and g["pincode"] == "500072"

    def test_create_site(self, admin):
        body = {"name": "TEST_Site484", "location": "Plot 12, KPHB", "pincode": "500072",
                "customerId": self.cid, "adminId": admin["user"]["id"]}
        r = requests.post(f"{API}/sites", json=body, headers=admin["H"])
        assert r.status_code in (200, 201), r.text
        d = r.json()
        TestCustomerSite.sid = d["id"]
        assert d["customerId"] == self.cid and d["pincode"] == "500072"

    def test_get_site_and_update(self, admin):
        d = _get(admin, "sites", self.sid)
        assert d, "site not in list"
        assert d["customerId"] == self.cid and d["pincode"] == "500072"
        r = requests.patch(f"{API}/sites/{self.sid}", json={"pincode": "560001"}, headers=admin["H"])
        assert r.status_code == 200, r.text
        g2 = _get(admin, "sites", self.sid)
        assert g2["pincode"] == "560001" and g2["customerId"] == self.cid

    def test_cleanup(self, admin):
        if self.sid:
            r = requests.delete(f"{API}/sites/{self.sid}", headers=admin["H"])
            assert r.status_code in (200, 204)
        if self.cid:
            r = requests.delete(f"{API}/customers/{self.cid}", headers=admin["H"])
            assert r.status_code in (200, 204), r.text
            g = _get(admin, "customers", self.cid)
            print("after delete customer in list:", g)
            assert g is None or g.get("deleted") or g.get("deletedAt")
