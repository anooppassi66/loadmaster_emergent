# Customer Profile (iteration 488): backend persists contactPerson / altPhone / notes on customers
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL", os.environ.get("EXPO_PUBLIC_BACKEND_URL", "")).rstrip("/")
ADMIN_ID = "mvrlsc83-iyunfoj"


@pytest.fixture(scope="module")
def client():
    if not BASE_URL:
        pytest.skip("EXPO_BACKEND_URL not set")
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken") or (d.get("session") or {}).get("token")
    if not tok:
        pytest.skip(f"no token in signin response keys={list(d)}")
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


@pytest.fixture(scope="module")
def customer(client):
    cid = f"test-{int(time.time())}"
    body = {"id": cid, "name": "TEST_ProfileFields Co", "phone": "9876500011", "adminId": ADMIN_ID,
            "createdAt": "2026-12-01T00:00:00Z"}
    r = client.post(f"{BASE_URL}/api/customers", json=body)
    assert r.status_code in (200, 201), r.text
    yield cid
    client.delete(f"{BASE_URL}/api/customers/{cid}")


def _get(client, cid):
    return next((c for c in client.get(f"{BASE_URL}/api/customers").json() if c["id"] == cid), None)


def test_patch_contact_fields_persist(client, customer):
    r = client.patch(f"{BASE_URL}/api/customers/{customer}",
                     json={"contactPerson": "TEST_Ravi", "altPhone": "9123456780", "notes": "TEST_note"})
    assert r.status_code == 200, r.text
    c = _get(client, customer)
    assert c and c["contactPerson"] == "TEST_Ravi"
    assert c["altPhone"] == "9123456780"
    assert c["notes"] == "TEST_note"


def test_delete_removes_customer(client, customer):
    r = client.delete(f"{BASE_URL}/api/customers/{customer}")
    assert r.status_code == 200
    assert _get(client, customer) is None
