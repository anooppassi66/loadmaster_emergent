# Iter 269: Trip model persists loadingPointId/Name + loading/site/delivery coords on CREATE (root-cause fix)
import os, time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
TS = str(int(time.time()))

LP_FIELDS = {
    "loadingPointName": "Koti",
    "loadingLat": 17.385,
    "loadingLng": 78.4867,
    "siteLat": 16.8,
    "siteLng": 78.6,
    "deliveryLat": 16.81,
    "deliveryLng": 78.61,
    "deliveryAddress": "TEST_Delivery Addr Achampet",
}


@pytest.fixture(scope="module")
def task():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code} {r.text}")
    j = r.json()
    tok = j.get("token") or j.get("sessionToken")
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    s.me = j.get("user") or j
    return s


@pytest.fixture(scope="module")
def refs(task):
    custs = [c for c in task.get(f"{BASE_URL}/api/customers").json() if not c.get("deleted")]
    mats = [m for m in task.get(f"{BASE_URL}/api/materials").json() if not m.get("deleted")]
    lps = task.get(f"{BASE_URL}/api/loading_points")
    lps = lps.json() if lps.status_code == 200 else []
    assert custs and mats
    return {"c": custs[0], "m": mats[0], "lp": (lps[0] if isinstance(lps, list) and lps else None)}


@pytest.fixture(scope="module")
def created(task):
    ids = []
    yield ids
    for tid in ids:
        task.delete(f"{BASE_URL}/api/trips/{tid}")


def _get_trip(task, tid):
    rows = task.get(f"{BASE_URL}/api/trips").json()
    return next((t for t in rows if t["id"] == tid), None)


class TestTripLoadingPointPersist:
    def _payload(self, task, refs, **extra):
        me = task.me
        lp = refs["lp"]
        return {
            "adminId": me.get("adminId") or me.get("id"),
            "customerId": refs["c"]["id"],
            "customerName": refs["c"].get("name"),
            "materialId": refs["m"]["id"],
            "materialName": refs["m"].get("name"),
            "date": "2026-01-15",
            "siteLandmark": f"TEST_Achampet_{TS}",
            "gstTrip": True,
            "status": "published",
            "loadingPointId": (lp or {}).get("id") or f"TEST_lp_{TS}",
            **LP_FIELDS,
            **extra,
        }

    # POST returns loading point fields
    def test_create_returns_lp(self, task, refs, created):
        r = task.post(f"{BASE_URL}/api/trips", json=self._payload(task, refs))
        assert r.status_code == 200, r.text
        d = r.json()
        created.append(d["id"])
        for k, v in LP_FIELDS.items():
            assert d.get(k) == v, (k, d.get(k))
        assert d.get("loadingPointId")
        assert not (d.get("dcNo") or "").strip(), "gstTrip must not consume DC"

    # GET /api/trips shows them persisted
    def test_get_persisted(self, task, created):
        t = _get_trip(task, created[0])
        assert t is not None
        for k, v in LP_FIELDS.items():
            assert t.get(k) == v, (k, t.get(k))
        assert isinstance(t["loadingLat"], float)
        assert t.get("loadingPointId")

    # PATCH edit keeps / updates loading point
    def test_patch_updates_lp(self, task, created):
        r = task.patch(f"{BASE_URL}/api/trips/{created[0]}", json={"loadingPointName": "Koti Yard 2", "loadingLat": 17.4})
        assert r.status_code == 200, r.text
        t = _get_trip(task, created[0])
        assert t["loadingPointName"] == "Koti Yard 2"
        assert t["loadingLat"] == 17.4
        assert t["deliveryAddress"] == LP_FIELDS["deliveryAddress"]

    # Trip without loading point → fields null (UI shows "not set")
    def test_create_without_lp(self, task, refs, created):
        p = self._payload(task, refs)
        for k in list(LP_FIELDS) + ["loadingPointId"]:
            p.pop(k, None)
        p["siteLandmark"] = f"TEST_NoLP_{TS}"
        r = task.post(f"{BASE_URL}/api/trips", json=p)
        assert r.status_code == 200, r.text
        created.append(r.json()["id"])
        t = _get_trip(task, r.json()["id"])
        assert t.get("loadingPointName") in (None, "")
        assert t.get("loadingPointId") in (None, "")

    # Bad type for loadingLat → 422 not 500
    def test_bad_lat_422(self, task, refs, created):
        p = self._payload(task, refs, loadingLat="not-a-number")
        r = task.post(f"{BASE_URL}/api/trips", json=p)
        if r.status_code == 200:
            created.append(r.json()["id"])
        assert r.status_code == 422, r.status_code

    # Delete → hidden from list
    def test_delete(self, task, created):
        tid = created[0]
        r = task.delete(f"{BASE_URL}/api/trips/{tid}")
        assert r.status_code == 200
        assert _get_trip(task, tid) is None
