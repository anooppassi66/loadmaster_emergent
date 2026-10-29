# Iteration 150: Deleting a driver bhatta must remove its 'bhatta-<id>' admin notification; other notifications untouched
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


def _user(d):
    return d.get("user") or d


@pytest.fixture(scope="module")
def ravi():
    return _signin(*RAVI)


@pytest.fixture(scope="module")
def sand():
    return _signin(*SAND)


@pytest.fixture(scope="module")
def ctx(ravi, sand):
    store = {"ids": []}
    yield store
    tok = ravi["sessionToken"]
    for bid in store["ids"]:
        requests.delete(f"{API}/driver_bhattas/{bid}", headers=_h(tok), timeout=20)
        requests.delete(f"{API}/system_notifications/bhatta-{bid}", headers=_h(tok), timeout=20)


def _sync(tok):
    r = requests.get(f"{API}/sync", headers=_h(tok), timeout=60)
    assert r.status_code == 200, r.text
    return r.json()


def _mk(ravi, sand, ctx, tag):
    su = _user(sand)
    bid = "TEST_" + uuid.uuid4().hex[:10]
    body = {"id": bid, "adminId": _user(ravi)["id"], "driverId": su["driverId"], "date": "2026-01-15",
            "amount": 1, "status": "pending", "note": f"TEST_{tag}", "vehicleId": "TEST_veh", "vehicleNumber": "TS09TEST"}
    r = requests.post(f"{API}/driver_bhattas", json=body, headers=_h(sand["sessionToken"]), timeout=20)
    assert r.status_code in (200, 201), r.text
    ctx["ids"].append(bid)
    nb = {"id": f"bhatta-{bid}", "adminId": _user(ravi)["id"], "kind": "driver_expense_added",
          "title": "Driver expense: ₹1.00", "body": f"Sand  TS09TEST  15 Jan 2026\nTEST_{tag}",
          "href": f"/driver/{su['driverId']}?section=bhatta", "targetRole": "admin",
          "excludeUserIds": [su["id"]], "readBy": []}
    r = requests.post(f"{API}/system_notifications", json=nb, headers=_h(sand["sessionToken"]), timeout=20)
    assert r.status_code in (200, 201), r.text
    return bid


class TestBhattaDeleteNotif:
    def test_create_two(self, ravi, sand, ctx):
        a = _mk(ravi, sand, ctx, "del1")
        b = _mk(ravi, sand, ctx, "del2")
        s = _sync(ravi["sessionToken"])
        ids = {n["id"]: n for n in s["system_notifications"]}
        assert f"bhatta-{a}" in ids and f"bhatta-{b}" in ids
        assert not ids[f"bhatta-{a}"].get("deleted")

    def test_driver_can_delete_bhatta_and_notif(self, sand, ravi, ctx):
        a = ctx["ids"][0]
        tok = sand["sessionToken"]
        r1 = requests.delete(f"{API}/driver_bhattas/{a}", headers=_h(tok), timeout=20)
        assert r1.status_code in (200, 204), r1.text
        r2 = requests.delete(f"{API}/system_notifications/bhatta-{a}", headers=_h(tok), timeout=20)
        assert r2.status_code in (200, 204), r2.text
        s = _sync(ravi["sessionToken"])
        n = [x for x in s["system_notifications"] if x["id"] == f"bhatta-{a}"]
        assert n and n[0].get("deleted") is True
        bh = [x for x in s["driver_bhattas"] if x["id"] == a]
        assert bh and bh[0].get("deleted") is True

    def test_second_notif_untouched(self, ravi, ctx):
        b = ctx["ids"][1]
        s = _sync(ravi["sessionToken"])
        n = [x for x in s["system_notifications"] if x["id"] == f"bhatta-{b}"]
        assert n and not n[0].get("deleted")

    def test_deleted_notif_not_in_list(self, ravi, ctx):
        a = ctx["ids"][0]
        r = requests.get(f"{API}/system_notifications", headers=_h(ravi["sessionToken"]), timeout=20)
        assert r.status_code == 200
        assert all(x["id"] != f"bhatta-{a}" for x in r.json())

    def test_stale_replay_does_not_resurrect(self, ravi, sand, ctx):
        # Driver outbox replay of the same create must not bring the notification back
        a = ctx["ids"][0]
        nb = {"id": f"bhatta-{a}", "adminId": _user(ravi)["id"], "kind": "driver_expense_added",
              "title": "x", "body": "x", "targetRole": "admin", "readBy": [],
              "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z"}
        requests.post(f"{API}/system_notifications", json=nb, headers=_h(sand["sessionToken"]), timeout=20)
        r = requests.get(f"{API}/system_notifications", headers=_h(ravi["sessionToken"]), timeout=20)
        assert all(x["id"] != f"bhatta-{a}" for x in r.json())
