# Iter 486: Customer shipping addresses, Quote shipToAddress, Sites decoupled from customers
import os
import pytest
import requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"


@pytest.fixture(scope="module")
def auth():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    return {"Authorization": f"Bearer {tok}"}, d.get("user", d)


@pytest.fixture(scope="module")
def created(auth):
    ids = {"customers": [], "sites": [], "quotes": []}
    yield ids
    h, _ = auth
    for q in ids["quotes"]:
        requests.delete(f"{API}/quotes/{q}", headers=h)
    for s in ids["sites"]:
        requests.delete(f"{API}/sites/{s}", headers=h)
    for c in ids["customers"]:
        requests.delete(f"{API}/customers/{c}", headers=h)


def get_one(h, coll, oid):
    r = requests.get(f"{API}/{coll}", headers=h)
    assert r.status_code == 200
    items = r.json() if isinstance(r.json(), list) else r.json().get("items", [])
    return next(x for x in items if x["id"] == oid)


SHIP = [{"id": "s1", "label": "Kompally Site", "address": "Plot 5, Main Rd", "city": "Kompally",
         "state": "Telangana (36)", "pincode": "500014"}]


# Customer: create with shipping addresses -> GET persisted
class TestCustomerShipping:
    def test_create_customer_default_same_as_billing(self, auth, created):
        h, u = auth
        r = requests.post(f"{API}/customers", headers=h, json={"name": "TEST_ShipDefault", "adminId": u["id"]})
        assert r.status_code in (200, 201), r.text
        c = r.json()
        created["customers"].append(c["id"])
        assert c.get("shippingSameAsBilling") is True
        assert "_id" not in c

    def test_create_and_update_shipping(self, auth, created):
        h, u = auth
        r = requests.post(f"{API}/customers", headers=h, json={
            "name": "TEST_ShipCust", "address": "Plot 1, KPHB", "city": "Kukatpally", "state": "Telangana (36)",
            "pincode": "500072", "shippingSameAsBilling": False, "shippingAddresses": SHIP, "adminId": u["id"]})
        assert r.status_code in (200, 201), r.text
        cid = r.json()["id"]
        created["customers"].append(cid)
        gd = get_one(h, "customers", cid)
        assert gd["shippingSameAsBilling"] is False
        assert gd["shippingAddresses"][0]["label"] == "Kompally Site"
        assert gd["shippingAddresses"][0]["pincode"] == "500014"
        # update: add second address
        two = SHIP + [{"id": "s2", "label": "Shamirpet", "address": "X Rd", "city": "Shamirpet",
                       "state": "Telangana (36)", "pincode": "500078"}]
        p = requests.patch(f"{API}/customers/{cid}", headers=h, json={"shippingAddresses": two})
        assert p.status_code == 200, p.text
        g2 = get_one(h, "customers", cid)
        assert len(g2["shippingAddresses"]) == 2
        assert g2["shippingAddresses"][1]["label"] == "Shamirpet"
        # toggle back to same as billing
        p2 = requests.patch(f"{API}/customers/{cid}", headers=h, json={"shippingSameAsBilling": True})
        assert p2.status_code == 200
        assert get_one(h, "customers", cid)["shippingSameAsBilling"] is True


# Quote accepts shipToAddress
class TestQuoteShipTo:
    def test_quote_ship_to(self, auth, created):
        h, u = auth
        r = requests.post(f"{API}/quotes", headers=h, json={
            "number": "QT-TEST486", "documentType": "quote", "date": "2026-12-01", "billToName": "TEST_ShipCust",
            "billToAddress": "Plot 1, KPHB", "shipToAddress": "Kompally Site, Plot 5, Main Rd, Kompally - 500014",
            "items": [], "adminId": u["id"]})
        assert r.status_code in (200, 201), r.text
        qid = r.json()["id"]
        created["quotes"].append(qid)
        g = get_one(h, "quotes", qid)
        assert g["shipToAddress"].startswith("Kompally Site")


# Sites: no customerId stored
class TestSitesNoCustomer:
    def test_site_customer_id_ignored(self, auth, created):
        h, u = auth
        r = requests.post(f"{API}/sites", headers=h, json={"name": "TEST_Site486", "location": "Kompally",
                                                          "pincode": "500014", "customerId": "abc", "adminId": u["id"]})
        assert r.status_code in (200, 201), r.text
        s = r.json()
        created["sites"].append(s["id"])
        assert "customerId" not in s
        assert s["pincode"] == "500014"
        g = get_one(h, "sites", s["id"])
        assert "customerId" not in g

    def test_site_put_customer_id_ignored(self, auth, created):
        h, _ = auth
        sid = created["sites"][0]
        p = requests.patch(f"{API}/sites/{sid}", headers=h, json={"name": "TEST_Site486", "customerId": "abc"})
        assert p.status_code == 200, p.text
        g = get_one(h, "sites", sid)
        assert "customerId" not in g

    def test_list_sites_no_customer_id(self, auth):
        h, _ = auth
        r = requests.get(f"{API}/sites", headers=h)
        assert r.status_code == 200
        items = r.json() if isinstance(r.json(), list) else r.json().get("items", [])
        assert len(items) > 0
        assert not [x["id"] for x in items if "customerId" in x]


def test_pincode_lookup(auth):
    h, _ = auth
    r = requests.get(f"{API}/pincode/500014", headers=h, timeout=30)
    assert r.status_code == 200, r.text
    print(r.json())
