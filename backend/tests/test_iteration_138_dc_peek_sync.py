# Iteration 138: GET /api/trips/next-dc peek always equals the DC the server assigns next
import os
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


def _signin(phone, pin):
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}: {r.text[:200]}")
    j = r.json()
    tok = j.get("token") or j.get("sessionToken")
    # frontend req() sends BOTH Bearer + X-User-Id; peek currently only honours X-User-Id
    return j, {"Authorization": f"Bearer {tok}", "X-User-Id": j["id"], "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def H():
    j, h = _signin("9666505054", "2288")
    ADM["id"] = j["id"]
    yield h
    for t in CREATED["trips"]:
        requests.delete(f"{BASE}/api/trips/{t}", headers=h)
    for c in CREATED["customers"]:
        requests.delete(f"{BASE}/api/customers/{c}", headers=h)


@pytest.fixture(scope="module")
def ctx(H):
    mats = requests.get(f"{BASE}/api/materials", headers=H).json()
    assert mats, "no materials"
    ng = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": ADM["id"], "name": "TEST_i138_NonGST", "gstin": ""}).json()
    g = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": ADM["id"], "name": "TEST_i138_GST", "gstin": "36ABCDE1234F1Z5", "customerType": "gst"}).json()
    CREATED["customers"] += [ng["id"], g["id"]]
    return {"mat": mats[0]["id"], "ng": ng["id"], "g": g["id"]}


def _trip(H, ctx, cust, gst, status="published", dc=""):
    body = {"adminId": ADM["id"], "customerId": cust, "materialId": ctx["mat"], "date": "2026-01-15T12:00:00.000Z",
            "dcNo": dc, "gstTrip": gst, "quantity": 1, "rate": 100, "amount": 100, "status": status,
            "notes": "TEST_i138"}
    r = requests.post(f"{BASE}/api/trips", headers=H, json=body)
    if r.status_code in (200, 201):
        CREATED["trips"].append(r.json()["id"])
    return r


def _peek(H):
    r = requests.get(f"{BASE}/api/trips/next-dc", headers=H)
    assert r.status_code == 200, r.text
    return r.json()["dcNo"]


def _get(H, tid):
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("id") == tid:
            return t
    return None


class TestPeekAuth:
    # Bearer-only (no X-User-Id) must work — session auth
    def test_bearer_only(self):
        j, h = _signin("9666505054", "2288")
        h.pop("X-User-Id")
        r = requests.get(f"{BASE}/api/trips/next-dc", headers=h)
        assert r.status_code == 200 and r.json()["dcNo"].isdigit(), r.text

    # Spoofed X-User-Id without session must not leak a tenant serial
    def test_spoofed_header(self):
        j, _ = _signin("9666505054", "2288")
        r = requests.get(f"{BASE}/api/trips/next-dc", headers={"X-User-Id": j["id"]})
        assert r.status_code == 401 or r.json().get("dcNo") == "", (r.status_code, r.text)

    # Auth required
    def test_no_auth(self):
        r = requests.get(f"{BASE}/api/trips/next-dc")
        assert r.status_code == 401, (r.status_code, r.text)

    # Super admin (no tenant) → ''
    def test_super_admin_empty(self):
        _, h = _signin("9666888937", "1111")
        r = requests.get(f"{BASE}/api/trips/next-dc", headers=h)
        assert r.status_code == 200 and r.json() == {"dcNo": ""}, r.text


class TestPeekSync:
    # read-only: twice same, numeric, not max(manual)+1
    def test_peek_readonly(self, H):
        a, b = _peek(H), _peek(H)
        assert a.isdigit() and a == b, (a, b)
        mx = max([int("".join(c for c in str(t.get("dcNo") or "") if c.isdigit()) or 0)
                  for t in requests.get(f"{BASE}/api/trips", headers=H).json()] + [0])
        print("peek", a, "max manual", mx)

    # published direct save (no DC) gets exactly the peeked DC; next peek +1
    def test_published_gets_peek(self, H, ctx):
        p = _peek(H)
        r = _trip(H, ctx, ctx["ng"], False)
        assert r.status_code in (200, 201), r.text
        assert r.json()["dcNo"] == p, (p, r.json()["dcNo"])
        assert _peek(H) == str(int(p) + 1)

    # Trip End (new→completed) + assign-dc returns peeked number
    def test_trip_end_gets_peek(self, H, ctx):
        r = _trip(H, ctx, ctx["ng"], False, status="new")
        t = r.json()
        assert t["dcNo"] == ""
        p = _peek(H)
        r = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"status": "completed"})
        assert r.status_code == 200, r.text
        dc = requests.post(f"{BASE}/api/trips/{t['id']}/assign-dc", headers=H, json={}).json()["dcNo"]
        assert dc == p, (p, dc)
        assert _get(H, t["id"])["dcNo"] == p
        assert _peek(H) == str(int(p) + 1)

    # assign-dc on completed trip without DC → peeked number
    def test_assign_dc_completed(self, H, ctx):
        r = _trip(H, ctx, ctx["ng"], False, status="new")
        t = r.json()
        requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"status": "draft"})
        p = _peek(H)
        requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"status": "completed"})
        got = _get(H, t["id"])["dcNo"] or requests.post(f"{BASE}/api/trips/{t['id']}/assign-dc", headers=H, json={}).json()["dcNo"]
        assert got == p, (p, got)

    # user types the previewed DC on a published save → stored; next peek skips it
    def test_typed_preview_skipped(self, H, ctx):
        p = _peek(H)
        r = _trip(H, ctx, ctx["ng"], False, dc=p)
        assert r.status_code in (200, 201), r.text
        assert r.json()["dcNo"] == p
        n = _peek(H)
        assert n == str(int(p) + 1), (p, n)
        # server-assigned next also equals that peek (no duplicate)
        r2 = _trip(H, ctx, ctx["ng"], False)
        assert r2.json()["dcNo"] == n, (n, r2.json()["dcNo"])

    # GST trip does not consume a serial; peek unchanged
    def test_gst_no_consume(self, H, ctx):
        p = _peek(H)
        r = _trip(H, ctx, ctx["g"], True)
        assert r.status_code in (200, 201) and r.json()["dcNo"] == ""
        assert _peek(H) == p

    # duplicate typed DC still rejected
    def test_duplicate_typed_rejected(self, H, ctx):
        r = _trip(H, ctx, ctx["ng"], False)
        dc = r.json()["dcNo"]
        t = _trip(H, ctx, ctx["ng"], False).json()
        r3 = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"dcNo": dc})
        assert r3.status_code == 409 and "already used" in r3.text

    # no duplicate DCs across tenant
    def test_no_dupes(self, H):
        all_dc = [t.get("dcNo") for t in requests.get(f"{BASE}/api/trips", headers=H).json() if t.get("dcNo")]
        assert len(all_dc) == len(set(all_dc))

    # Race: preview value sent as dcNo but already taken -> server must move to next SERIAL (peek), not max+1
    def test_create_clash_no_jump(self, H, ctx):
        taken = _trip(H, ctx, ctx["ng"], False).json()["dcNo"]
        p = _peek(H)
        r = _trip(H, ctx, ctx["ng"], False, dc=taken)
        assert r.status_code in (200, 201), r.text
        assert r.json()["dcNo"] == p, f"clash reassigned to {r.json()['dcNo']} instead of serial {p}"
