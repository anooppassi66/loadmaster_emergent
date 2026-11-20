# Iter 324: Driver Edit Loading lock — driver may edit loading fields only while trip is new/loading; admin always.
import os, time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
TS = str(int(time.time()))


def _login(phone, pin):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {phone} {r.status_code} {r.text}")
    j = r.json()
    tok = j.get("token") or j.get("sessionToken")
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    s.me = j.get("user") or j
    # The app attaches X-User-Id on every request (src/api.ts)
    s.headers["X-User-Id"] = s.me.get("id")
    s.tok = tok
    return s


@pytest.fixture(scope="module")
def admin():
    return _login("9666505054", "2288")


@pytest.fixture(scope="module")
def driver():
    return _login("9000000017", "9017")


@pytest.fixture(scope="module")
def trip(admin, driver):
    custs = [c for c in admin.get(f"{BASE_URL}/api/customers").json() if not c.get("deleted")]
    mats = [m for m in admin.get(f"{BASE_URL}/api/materials").json() if not m.get("deleted")]
    vehs = [v for v in admin.get(f"{BASE_URL}/api/vehicles").json() if not v.get("deleted")]
    assert custs and mats and vehs
    me = admin.me
    payload = {
        "adminId": me.get("adminId") or me.get("id"),
        "customerId": custs[0]["id"], "customerName": custs[0].get("name"),
        "materialId": mats[0]["id"], "materialName": mats[0].get("name"),
        "date": "2026-01-15", "siteLandmark": f"TEST_EditLoad_{TS}",
        "status": "new", "driverId": driver.me.get("driverId"),
    }
    r = admin.post(f"{BASE_URL}/api/trips", json=payload)
    assert r.status_code == 200, r.text
    t = r.json()
    t["_vehs"] = vehs
    yield t
    admin.delete(f"{BASE_URL}/api/trips/{t['id']}")


def _get(s, tid):
    return next((x for x in s.get(f"{BASE_URL}/api/trips").json() if x["id"] == tid), None)


class TestDriverEditLoadingLock:
    # driver starts trip (new -> loading) with loading fields
    def test_driver_start_loading(self, driver, trip):
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={
            "status": "loading", "vehicleId": trip["_vehs"][0]["id"],
            "loadingPointName": "TEST_Koti", "loadingLat": 17.38, "loadingLng": 78.48,
            "purchaseQuantity": 10, "purchaseRate": 500, "paymentSource": "self",
        })
        assert r.status_code == 200, r.text
        assert _get(driver, trip["id"])["status"] == "loading"

    # driver edits loading fields while loading -> 200
    def test_driver_edit_while_loading(self, driver, trip):
        v = trip["_vehs"][-1]["id"]
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseRate": 650, "purchaseQuantity": 12, "vehicleId": v})
        assert r.status_code == 200, r.text
        t = _get(driver, trip["id"])
        assert t["purchaseRate"] == 650 and t["purchaseQuantity"] == 12 and t["vehicleId"] == v
        assert t["status"] == "loading"

    # admin marks completed; driver loading edit -> 409
    def test_driver_edit_completed_409(self, admin, driver, trip):
        r = admin.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"status": "completed"})
        assert r.status_code == 200, r.text
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseRate": 999})
        assert r.status_code == 409, r.text
        assert "locked" in r.text.lower()
        assert _get(admin, trip["id"])["purchaseRate"] == 650

    # each locked field individually rejected for driver on completed trip
    @pytest.mark.parametrize("field,val", [("vehicleId", "TEST_v"), ("loadingPointName", "TEST_X"),
                                           ("loadingLat", 1.0), ("purchaseQuantity", 99),
                                           ("paymentSource", "advance"), ("date", "2026-01-01T00:00:00.000Z")])
    def test_driver_locked_fields(self, driver, trip, field, val):
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={field: val})
        assert r.status_code == 409, f"{field}: {r.status_code} {r.text}"

    # unchanged locked value is NOT rejected (no-op resend)
    def test_driver_same_value_ok(self, driver, trip):
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseRate": 650})
        assert r.status_code == 200, r.text

    # admin may edit completed trip loading; status stays completed
    def test_admin_edit_completed(self, admin, trip):
        r = admin.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseRate": 700, "purchaseQuantity": 11})
        assert r.status_code == 200, r.text
        t = _get(admin, trip["id"])
        assert t["purchaseRate"] == 700 and t["status"] == "completed"

    # Bearer-only driver (no X-User-Id) must ALSO be locked — guard should use the session user
    def test_driver_bearer_only_locked(self, driver, trip):
        r = requests.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseRate": 123},
                           headers={"Authorization": f"Bearer {driver.tok}"})
        assert r.status_code == 409, f"{r.status_code} purchaseRate={r.json().get('purchaseRate') if r.ok else ''}"

    # draft trip also locked for driver
    def test_driver_edit_draft_409(self, admin, driver, trip):
        r = admin.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"status": "draft"})
        assert r.status_code == 200, r.text
        r = driver.patch(f"{BASE_URL}/api/trips/{trip['id']}", json={"purchaseQuantity": 5})
        assert r.status_code == 409, r.text
