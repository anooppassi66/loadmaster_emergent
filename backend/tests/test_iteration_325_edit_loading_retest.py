# Iter 325: retest Edit Loading fixes — session-user based lock (spoofed X-User-Id), admin Start/End trip regression
import os, time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
TS = str(int(time.time()))


def _login(phone, pin):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {phone} {r.status_code}")
    j = r.json()
    s.tok = j.get("token") or j.get("sessionToken")
    s.me = j.get("user") or j
    s.headers.update({"Authorization": f"Bearer {s.tok}", "Content-Type": "application/json", "X-User-Id": s.me["id"]})
    return s


@pytest.fixture(scope="module")
def admin():
    return _login("9666505054", "2288")


@pytest.fixture(scope="module")
def driver():
    return _login("9000000017", "9017")


def _mk(admin, driver_id=None, tag="A"):
    c = [x for x in admin.get(f"{BASE_URL}/api/customers").json() if not x.get("deleted")][0]
    m = [x for x in admin.get(f"{BASE_URL}/api/materials").json() if not x.get("deleted")][0]
    r = admin.post(f"{BASE_URL}/api/trips", json={
        "adminId": admin.me.get("adminId") or admin.me["id"], "customerId": c["id"], "customerName": c.get("name"),
        "materialId": m["id"], "materialName": m.get("name"), "date": "2026-01-15",
        "siteLandmark": f"TEST_Iter325_{tag}_{TS}", "status": "new", **({"driverId": driver_id} if driver_id else {})})
    assert r.status_code == 200, r.text
    return r.json()


def _get(s, tid):
    return next((x for x in s.get(f"{BASE_URL}/api/trips").json() if x["id"] == tid), None)


@pytest.fixture(scope="module")
def vehs(admin):
    return [v for v in admin.get(f"{BASE_URL}/api/vehicles").json() if not v.get("deleted")]


class TestLockSessionUser:
    # driver session + spoofed admin X-User-Id must still be locked on completed trip
    def test_spoofed_header_locked(self, admin, driver, vehs):
        t = _mk(admin, driver.me.get("driverId"), "spoof")
        try:
            assert driver.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"status": "loading", "vehicleId": vehs[0]["id"],
                                "purchaseQuantity": 10, "purchaseRate": 500}).status_code == 200
            assert admin.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"status": "completed"}).status_code == 200
            r = requests.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"purchaseRate": 111},
                               headers={"Authorization": f"Bearer {driver.tok}", "X-User-Id": admin.me["id"]})
            assert r.status_code in (403, 409), f"{r.status_code} {r.text[:200]}"
            assert _get(admin, t["id"])["purchaseRate"] == 500
        finally:
            admin.delete(f"{BASE_URL}/api/trips/{t['id']}")

    # driver non-locked update (e.g. delivery fields) on loading trip still OK; bearer-only edit while loading OK
    def test_driver_bearer_only_loading_ok(self, admin, driver, vehs):
        t = _mk(admin, driver.me.get("driverId"), "bo")
        try:
            assert driver.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"status": "loading", "vehicleId": vehs[0]["id"],
                                "purchaseQuantity": 10, "purchaseRate": 500}).status_code == 200
            r = requests.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"purchaseRate": 520},
                               headers={"Authorization": f"Bearer {driver.tok}"})
            assert r.status_code == 200, r.text
            assert _get(admin, t["id"])["purchaseRate"] == 520
        finally:
            admin.delete(f"{BASE_URL}/api/trips/{t['id']}")


class TestAdminStartEnd:
    # admin Start Trip (new->loading) then End Trip (loading->completed) still succeed
    def test_admin_start_end(self, admin, vehs):
        t = _mk(admin, None, "adm")
        try:
            r = admin.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"status": "loading", "vehicleId": vehs[0]["id"],
                            "purchaseQuantity": 8, "purchaseRate": 400, "paymentSource": "self"})
            assert r.status_code == 200, r.text
            assert _get(admin, t["id"])["status"] == "loading"
            r = admin.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"status": "completed", "quantity": 8, "rate": 900})
            assert r.status_code == 200, r.text
            g = _get(admin, t["id"])
            assert g["status"] == "completed" and g["rate"] == 900
            r = admin.patch(f"{BASE_URL}/api/trips/{t['id']}", json={"purchaseRate": 450})
            assert r.status_code == 200 and _get(admin, t["id"])["purchaseRate"] == 450
        finally:
            admin.delete(f"{BASE_URL}/api/trips/{t['id']}")
