# Iteration 149: Driver bhatta with vehicleId/vehicleNumber + admin system_notification (id bhatta-<id>) idempotent & read state
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"

RAVI = ("9666505054", "2288")
SAND = ("9000000017", "9017")


def _signin(phone, pin):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def ravi():
    d = _signin(*RAVI)
    return d


@pytest.fixture(scope="module")
def sand():
    d = _signin(*SAND)
    return d


@pytest.fixture(scope="module")
def created(ravi, sand):
    store = {}
    yield store
    # cleanup
    tok = ravi["sessionToken"]
    if store.get("bhatta_id"):
        requests.delete(f"{API}/driver_bhattas/{store['bhatta_id']}", headers=_h(tok), timeout=20)
        requests.delete(f"{API}/system_notifications/bhatta-{store['bhatta_id']}", headers=_h(tok), timeout=20)


def _user(d):
    return d.get("user") or d


class TestDriverExpenseNotif:
    def test_signin_tokens(self, ravi, sand):
        assert ravi.get("sessionToken")
        assert sand.get("sessionToken")
        su = _user(sand)
        assert su.get("role") == "driver"
        assert su.get("driverId")

    def test_driver_creates_bhatta_with_vehicle(self, ravi, sand, created):
        su = _user(sand)
        bid = "TEST_" + uuid.uuid4().hex[:10]
        body = {
            "id": bid,
            "adminId": _user(ravi)["id"],
            "driverId": su["driverId"],
            "date": "2026-01-15",
            "amount": 1,
            "status": "pending",
            "note": "TEST_notif",
            "vehicleId": "TEST_veh",
            "vehicleNumber": "TS09TEST",
        }
        r = requests.post(f"{API}/driver_bhattas", json=body, headers=_h(sand["sessionToken"]), timeout=20)
        assert r.status_code in (200, 201), r.text
        created["bhatta_id"] = bid
        d = r.json()
        assert d["vehicleId"] == "TEST_veh"
        assert d["vehicleNumber"] == "TS09TEST"

    def test_admin_sees_bhatta_vehicle_via_sync(self, ravi, created):
        r = requests.get(f"{API}/sync", headers=_h(ravi["sessionToken"]), timeout=60)
        assert r.status_code == 200, r.text
        rows = [b for b in r.json().get("driver_bhattas", []) if b.get("id") == created["bhatta_id"]]
        assert len(rows) == 1
        assert rows[0]["vehicleNumber"] == "TS09TEST"

    def test_driver_pushes_notification_idempotent(self, ravi, sand, created):
        nid = f"bhatta-{created['bhatta_id']}"
        body = {
            "id": nid,
            "adminId": _user(ravi)["id"],
            "kind": "driver_expense_added",
            "title": "Driver expense: ₹1.00",
            "body": "Sand  TS09TEST  15 Jan 2026",
            "href": f"/driver/{_user(sand)['driverId']}?section=bhatta",
            "targetRole": "admin",
            "excludeUserIds": [_user(sand)["id"]],
            "readBy": [],
        }
        for _ in range(2):
            r = requests.post(f"{API}/system_notifications", json=body, headers=_h(sand["sessionToken"]), timeout=20)
            assert r.status_code in (200, 201), r.text
        r = requests.get(f"{API}/sync", headers=_h(ravi["sessionToken"]), timeout=60)
        rows = [n for n in r.json().get("system_notifications", []) if n.get("id") == nid]
        assert len(rows) == 1, f"expected 1 notification, got {len(rows)}"
        assert rows[0]["kind"] == "driver_expense_added"
        assert rows[0]["targetRole"] == "admin"

    def test_admin_mark_read_persists(self, ravi, created):
        nid = f"bhatta-{created['bhatta_id']}"
        uid = _user(ravi)["id"]
        r = requests.patch(f"{API}/system_notifications/{nid}", json={"readBy": [uid]}, headers=_h(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200, r.text
        r = requests.get(f"{API}/sync", headers=_h(ravi["sessionToken"]), timeout=60)
        rows = [n for n in r.json().get("system_notifications", []) if n.get("id") == nid]
        assert rows and uid in (rows[0].get("readBy") or [])
