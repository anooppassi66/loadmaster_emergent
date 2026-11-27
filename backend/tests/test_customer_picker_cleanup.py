# Select Customer sheet support: list Ravi's customers + cleanup of TEST customer created via picker "Add New Customer"
import os
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
TEST_NAME = os.environ.get("TEST_CUST_NAME", "TEST_PickerAdd 455")


def _token():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=30)
    assert r.status_code == 200, r.text
    d = r.json()
    return d.get("token") or d.get("sessionToken") or d.get("session", {}).get("token")


def test_list_and_cleanup_picker_customer():
    t = _token()
    h = {"Authorization": f"Bearer {t}"}
    r = requests.get(f"{BASE_URL}/api/customers", headers=h, timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data, list)
    for c in data:
        print(c.get("id"), c.get("name"), c.get("gstin"), c.get("phone"))
    mine = [c for c in data if c.get("name") == TEST_NAME and c.get("phone") == "9000045501"]
    for c in mine:
        d = requests.delete(f"{BASE_URL}/api/customers/{c['id']}", headers=h, timeout=30)
        print("DELETE", c["id"], d.status_code, d.text[:120])
        assert d.status_code in (200, 204)
    after = requests.get(f"{BASE_URL}/api/customers", headers=h, timeout=30).json()
    assert not any(c.get("name") == TEST_NAME for c in after)
