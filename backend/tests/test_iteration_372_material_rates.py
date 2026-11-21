# Iter 372: Material default purchase/sale rates + Customer.materialRates (customer-wise sale rate)
import os
import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    u = d.get("user", d)
    return {"Authorization": f"Bearer {tok}", "_aid": u.get("id")}


@pytest.fixture(scope="module")
def material(H):
    H = dict(H); aid = H.pop("_aid")
    r = requests.post(f"{API}/materials", json={"adminId": aid, "name": "TEST_MAT_API372", "purchaseRate": 650, "saleRate": 780}, headers=H)
    assert r.status_code in (200, 201), r.text
    m = r.json()
    yield m
    requests.delete(f"{API}/materials/{m['id']}", headers=H)


@pytest.fixture(scope="module")
def customer(H):
    H = dict(H); aid = H.pop("_aid")
    r = requests.post(f"{API}/customers", json={"adminId": aid, "name": "TEST_CUST_API372", "phone": ""}, headers=H)
    assert r.status_code in (200, 201), r.text
    c = r.json()
    yield c
    requests.delete(f"{API}/customers/{c['id']}", headers=H)


# Material rates: create persists purchaseRate/saleRate
def test_material_create_rates(H, material):
    assert material["purchaseRate"] == 650 and material["saleRate"] == 780
    lst = requests.get(f"{API}/materials", headers=H).json()
    m = next(x for x in lst if x["id"] == material["id"])
    assert m["purchaseRate"] == 650 and m["saleRate"] == 780
    assert "_id" not in m


# Material rates: update persists
def test_material_update_rates(H, material):
    r = requests.patch(f"{API}/materials/{material['id']}", json={**material, "saleRate": 800}, headers=H)
    assert r.status_code == 200, r.text
    m = next(x for x in requests.get(f"{API}/materials", headers=H).json() if x["id"] == material["id"])
    assert m["saleRate"] == 800 and m["purchaseRate"] == 650


# Material rates: null clears
def test_material_rates_nullable(H, material):
    r = requests.patch(f"{API}/materials/{material['id']}", json={**material, "saleRate": 800, "purchaseRate": None}, headers=H)
    assert r.status_code == 200, r.text
    m = next(x for x in requests.get(f"{API}/materials", headers=H).json() if x["id"] == material["id"])
    assert m.get("purchaseRate") is None
    requests.patch(f"{API}/materials/{material['id']}", json={**m, "purchaseRate": 650}, headers=H)


# Customer materialRates dict persists and can be cleared
def test_customer_material_rates(H, customer, material):
    r = requests.patch(f"{API}/customers/{customer['id']}", json={**customer, "materialRates": {material["id"]: 900}}, headers=H)
    assert r.status_code == 200, r.text
    c = next(x for x in requests.get(f"{API}/customers", headers=H).json() if x["id"] == customer["id"])
    assert c["materialRates"] == {material["id"]: 900}
    r = requests.patch(f"{API}/customers/{customer['id']}", json={**c, "materialRates": {}}, headers=H)
    assert r.status_code == 200
    c = next(x for x in requests.get(f"{API}/customers", headers=H).json() if x["id"] == customer["id"])
    assert not c.get("materialRates")


# Invalid rate types are rejected (422) not 500
def test_material_invalid_rate(H):
    r = requests.post(f"{API}/materials", json={"name": "TEST_MAT_BAD372", "saleRate": "abc"}, headers=H)
    assert r.status_code == 422, r.status_code
