# Iteration 110: Bill of Supply (non-GST business) — gstRegistered setting, BOS counter, quote.billOfSupply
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
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
DEVICE = "e2e-test-device-1"


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN, "deviceId": DEVICE}, timeout=20)
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code} {r.text}")
    d = r.json()
    tok = d.get("sessionToken")
    uid = (d.get("user") or d).get("id")
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    yield s, uid
    # restore gstRegistered=true
    s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": True}, timeout=20)


def _peek(s, uid):
    r = s.get(f"{API}/business-settings/peek-counters?adminId={uid}", timeout=20)
    assert r.status_code == 200, r.text
    return r.json()


# Business settings gstRegistered toggle
class TestGstRegisteredSetting:
    def test_default_true_or_missing(self, ravi):
        s, uid = ravi
        r = s.get(f"{API}/business-settings?adminId={uid}", timeout=20)
        assert r.status_code == 200
        assert r.json().get("gstRegistered", True) is not False

    def test_set_false_persists(self, ravi):
        s, uid = ravi
        r = s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": False}, timeout=20)
        assert r.status_code == 200, r.text
        assert r.json()["gstRegistered"] is False
        g = s.get(f"{API}/business-settings?adminId={uid}", timeout=20).json()
        assert g["gstRegistered"] is False

    def test_set_true_persists(self, ravi):
        s, uid = ravi
        r = s.patch(f"{API}/business-settings?adminId={uid}", json={"gstRegistered": True}, timeout=20)
        assert r.status_code == 200
        assert s.get(f"{API}/business-settings?adminId={uid}", timeout=20).json()["gstRegistered"] is True


# BOS counter series
class TestBosCounter:
    def test_peek_has_bos(self, ravi):
        s, uid = ravi
        p = _peek(s, uid)
        assert "bosCounter" in p and isinstance(p["bosCounter"], int)

    def test_next_invoice_bos_increments_only_bos(self, ravi):
        s, uid = ravi
        before = _peek(s, uid)
        r = s.post(f"{API}/business-settings/next-invoice?adminId={uid}&kind=bos", timeout=20)
        assert r.status_code == 200
        assert r.json()["invoiceCounter"] == before["bosCounter"] + 1
        after = _peek(s, uid)
        assert after["bosCounter"] == before["bosCounter"] + 1
        assert after["invoiceCounter"] == before["invoiceCounter"]
        assert after["quoteCounter"] == before["quoteCounter"]

    def test_ensure_counter_bos(self, ravi):
        s, uid = ravi
        before = _peek(s, uid)
        r = s.post(f"{API}/business-settings/ensure-counter?adminId={uid}",
                   json={"kind": "bos", "value": before["bosCounter"]}, timeout=20)
        assert r.status_code == 200, r.text
        after = _peek(s, uid)
        assert after["bosCounter"] == before["bosCounter"]  # $max never decreases / no-op
        assert after["invoiceCounter"] == before["invoiceCounter"]

    def test_ensure_counter_bad_kind(self, ravi):
        s, uid = ravi
        r = s.post(f"{API}/business-settings/ensure-counter?adminId={uid}",
                   json={"kind": "xyz", "value": 1}, timeout=20)
        assert r.status_code == 400


# Quote with billOfSupply persistence
class TestBosQuote:
    def test_create_bos_invoice_and_cleanup(self, ravi):
        s, uid = ravi
        qid = "TEST_bos_" + uuid.uuid4().hex[:8]
        body = {"id": qid, "adminId": uid, "number": "BOS-TEST", "documentType": "invoice",
                "billOfSupply": True, "date": "2026-01-15", "billToName": "TEST_Cust",
                "items": [{"name": "Sand", "qty": 2, "rate": 100, "cgstPct": 0, "sgstPct": 0}],
                "subTotal": 200, "cgstAmount": 0, "sgstAmount": 0, "total": 200}
        r = s.post(f"{API}/quotes", json=body, timeout=20)
        assert r.status_code in (200, 201), r.text
        assert r.json()["billOfSupply"] is True
        rows = s.get(f"{API}/quotes", timeout=20).json()
        row = next((x for x in rows if x["id"] == qid), None)
        assert row and row["billOfSupply"] is True and row["total"] == 200
        d = s.delete(f"{API}/quotes/{qid}", timeout=20)
        assert d.status_code in (200, 204)

    def test_default_billofsupply_false(self, ravi):
        s, uid = ravi
        qid = "TEST_inv_" + uuid.uuid4().hex[:8]
        body = {"id": qid, "adminId": uid, "number": "INV-TEST", "documentType": "invoice",
                "date": "2026-01-15", "billToName": "TEST_Cust", "items": []}
        r = s.post(f"{API}/quotes", json=body, timeout=20)
        assert r.status_code in (200, 201), r.text
        assert r.json()["billOfSupply"] is False
        s.delete(f"{API}/quotes/{qid}", timeout=20)
