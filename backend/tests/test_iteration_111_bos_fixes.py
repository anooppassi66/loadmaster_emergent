# Iteration 111: Bill of Supply retest — ensure-counter returns bosCounter, settings toggle restore
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    d = r.json()
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {d.get('sessionToken')}", "Content-Type": "application/json"})
    uid = (d.get("user") or d).get("id")
    yield s, uid
    s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": True}, timeout=20)


# ensure-counter response now includes bosCounter (all kinds)
class TestEnsureCounterBos:
    @pytest.mark.parametrize("kind", ["bos", "invoice", "quote"])
    def test_response_has_all_counters(self, ravi, kind):
        s, uid = ravi
        p = s.get(f"{API}/business-settings/peek-counters?adminId={uid}", timeout=20).json()
        field = {"bos": "bosCounter", "invoice": "invoiceCounter", "quote": "quoteCounter"}[kind]
        r = s.post(f"{API}/business-settings/ensure-counter?adminId={uid}",
                   json={"kind": kind, "value": p[field]}, timeout=20)
        assert r.status_code == 200, r.text
        j = r.json()
        assert set(j.keys()) >= {"invoiceCounter", "quoteCounter", "bosCounter"}
        assert j["bosCounter"] == p["bosCounter"]
        assert j["invoiceCounter"] == p["invoiceCounter"]
        assert j["quoteCounter"] == p["quoteCounter"]

    def test_ensure_lower_value_noop(self, ravi):
        s, uid = ravi
        p = s.get(f"{API}/business-settings/peek-counters?adminId={uid}", timeout=20).json()
        r = s.post(f"{API}/business-settings/ensure-counter?adminId={uid}", json={"kind": "bos", "value": 0}, timeout=20)
        assert r.status_code == 200
        assert r.json()["bosCounter"] == p["bosCounter"]

    def test_bad_value(self, ravi):
        s, uid = ravi
        r = s.post(f"{API}/business-settings/ensure-counter?adminId={uid}", json={"kind": "bos", "value": "x"}, timeout=20)
        assert r.status_code == 400


# gstRegistered round-trip
class TestGstToggle:
    def test_false_then_true(self, ravi):
        s, uid = ravi
        assert s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": False}, timeout=20).json()["gstRegistered"] is False
        assert s.get(f"{API}/business-settings?adminId={uid}", timeout=20).json()["gstRegistered"] is False
        assert s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": True}, timeout=20).json()["gstRegistered"] is True
        assert s.get(f"{API}/business-settings?adminId={uid}", timeout=20).json()["gstRegistered"] is True
