# Iteration 137: GST customer trips get NO DC number; Non-GST trips keep the atomic serial
import os
import concurrent.futures as cf
import pytest
import requests


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not url:
        txt = open("/app/frontend/.env").read()
        url = txt.split("EXPO_PUBLIC_BACKEND_URL=")[1].split()[0].strip().strip('"')
    return url.rstrip("/")


BASE = _base()
CREATED = {"customers": [], "trips": []}
ADM = {}


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    j = r.json()
    tok = j.get("token") or j.get("sessionToken")
    h = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    ADM["id"] = j["id"]  # client stamps adminId (tenant owner) on every record
    yield h
    for t in CREATED["trips"]:
        requests.delete(f"{BASE}/api/trips/{t}", headers=h)
    for c in CREATED["customers"]:
        requests.delete(f"{BASE}/api/customers/{c}", headers=h)


@pytest.fixture(scope="module")
def ctx(H):
    mats = requests.get(f"{BASE}/api/materials", headers=H).json()
    assert mats, "no materials"
    mat = mats[0]["id"]
    ng = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": ADM["id"], "name": "TEST_NonGST_Cust", "gstin": ""}).json()
    g = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": ADM["id"], "name": "TEST_GST_Cust", "gstin": "36ABCDE1234F1Z5", "customerType": "gst"}).json()
    CREATED["customers"] += [ng["id"], g["id"]]
    return {"mat": mat, "ng": ng["id"], "g": g["id"]}


def _trip(H, ctx, cust, gst, status="published", dc=""):
    body = {"adminId": ADM["id"], "customerId": cust, "materialId": ctx["mat"], "date": "2026-01-15T12:00:00.000Z",
            "dcNo": dc, "gstTrip": gst, "quantity": 1, "rate": 100, "amount": 100, "status": status}
    r = requests.post(f"{BASE}/api/trips", headers=H, json=body)
    assert r.status_code in (200, 201), r.text
    t = r.json()
    CREATED["trips"].append(t["id"])
    return t


def _get(H, tid):
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("id") == tid:
            return t
    return None


class TestGstTripDc:
    # Non-GST → DC; GST → none; next Non-GST is consecutive (GST didn't consume a serial)
    def test_published_sequence(self, H, ctx):
        a = _trip(H, ctx, ctx["ng"], False)
        assert a["dcNo"].isdigit(), a
        g = _trip(H, ctx, ctx["g"], True)
        assert g["dcNo"] == "" and g["gstTrip"] is True
        b = _trip(H, ctx, ctx["ng"], False)
        assert int(b["dcNo"]) == int(a["dcNo"]) + 1, (a["dcNo"], b["dcNo"])
        stored = _get(H, g["id"])
        assert stored["dcNo"] == "" and stored["gstTrip"] is True
        ctx["last"] = int(b["dcNo"])

    # assign-dc endpoint returns '' for GST trips
    def test_assign_dc_gst(self, H, ctx):
        g = _trip(H, ctx, ctx["g"], True)
        r = requests.post(f"{BASE}/api/trips/{g['id']}/assign-dc", headers=H, json={})
        assert r.status_code == 200 and r.json() == {"dcNo": ""}
        assert _get(H, g["id"])["dcNo"] == ""

    # new → completed flow (Trip End) for GST: no DC even when patch body lacks gstTrip
    def test_gst_trip_end_no_dc(self, H, ctx):
        g = _trip(H, ctx, ctx["g"], True, status="new")
        r = requests.patch(f"{BASE}/api/trips/{g['id']}", headers=H, json={"status": "draft"})
        assert r.status_code == 200
        r = requests.patch(f"{BASE}/api/trips/{g['id']}", headers=H, json={"status": "completed"})
        assert r.status_code == 200, r.text
        assert (r.json().get("dcNo") or "") == ""
        r2 = requests.post(f"{BASE}/api/trips/{g['id']}/assign-dc", headers=H, json={})
        assert r2.json() == {"dcNo": ""}
        assert _get(H, g["id"])["dcNo"] == ""

    # new → completed flow for Non-GST: DC assigned at Trip End, next consecutive
    def test_nongst_trip_end_dc(self, H, ctx):
        t = _trip(H, ctx, ctx["ng"], False, status="new")
        assert t["dcNo"] == ""
        r = requests.post(f"{BASE}/api/trips/{t['id']}/assign-dc", headers=H, json={})
        assert r.status_code == 409
        r = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"status": "completed"})
        assert r.status_code == 200, r.text
        dc = requests.post(f"{BASE}/api/trips/{t['id']}/assign-dc", headers=H, json={}).json()["dcNo"]
        assert int(dc) == ctx["last"] + 1, (dc, ctx["last"])
        assert _get(H, t["id"])["dcNo"] == dc
        ctx["last"] = int(dc)

    # Old GST-customer trip without the flag keeps old behaviour (gets/keeps DC)
    def test_old_trip_without_flag(self, H, ctx):
        body = {"adminId": ADM["id"], "customerId": ctx["g"], "materialId": ctx["mat"], "date": "2026-01-15T12:00:00.000Z",
                "dcNo": "", "quantity": 1, "rate": 1, "amount": 1, "status": "published"}
        t = requests.post(f"{BASE}/api/trips", headers=H, json=body).json()
        CREATED["trips"].append(t["id"])
        assert t["dcNo"].isdigit()
        r = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"siteLandmark": "x"})
        assert r.status_code == 200 and _get(H, t["id"])["dcNo"] == t["dcNo"]
        ctx["last"] = int(t["dcNo"])

    # Manual duplicate DC still rejected with 409
    def test_manual_duplicate_dc(self, H, ctx):
        t = _trip(H, ctx, ctx["ng"], False)
        r = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"dcNo": str(ctx["last"])})
        assert r.status_code == 409 and "already used" in r.text

    # Concurrency: parallel Non-GST + GST creates → unique DCs for Non-GST, none for GST
    def test_parallel_no_duplicates(self, H, ctx):
        def mk(i):
            return _trip(H, ctx, ctx["ng"] if i % 2 == 0 else ctx["g"], i % 2 == 1)
        with cf.ThreadPoolExecutor(8) as ex:
            res = list(ex.map(mk, range(10)))
        ng = [r["dcNo"] for r in res if not r["gstTrip"]]
        gs = [r["dcNo"] for r in res if r["gstTrip"]]
        assert all(d.isdigit() for d in ng) and len(set(ng)) == len(ng), ng
        assert all(d == "" for d in gs), gs
        all_dc = [t.get("dcNo") for t in requests.get(f"{BASE}/api/trips", headers=H).json()
                  if t.get("dcNo") and not t.get("deleted")]
        assert len(all_dc) == len(set(all_dc)), "duplicate DC numbers across tenant"
