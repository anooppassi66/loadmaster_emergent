# Iteration 189 — E-Way Bill Phase 1: Quote.ewb field persistence (create / update / extend / cancel / delete)
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
ADMIN_ID = "mvrlsc83-iyunfoj"  # Task (GSTIN 36…)
CUST_ID = "mvw3w5u6-lr6v9h2"  # Twins Canduer


@pytest.fixture(scope="module")
def s():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code}")
    ss = requests.Session()
    ss.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
    return ss


def _inv(num, ewb=None):
    d = {"number": num, "adminId": ADMIN_ID, "documentType": "invoice", "billOfSupply": False, "status": "sent",
         "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": CUST_ID,
         "billToName": "Twins Canduer", "placeOfSupply": "Telangana (36)",
         "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 60, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "subTotal": 60000, "cgstAmount": 1500, "sgstAmount": 1500, "igstAmount": 0, "total": 63000}
    if ewb is not None:
        d["ewb"] = ewb
    return d


def _get(s, oid):
    return next((x for x in s.get(f"{BASE_URL}/api/quotes").json() if x["id"] == oid), None)


class TestEwbPersistence:
    ids = {}

    def test_create_without_ewb_defaults_null(self, s):
        r = s.post(f"{BASE_URL}/api/quotes", json=_inv("INV-TESTEWB1"))
        assert r.status_code == 200, r.text
        TestEwbPersistence.ids["q"] = r.json()["id"]
        q = _get(s, r.json()["id"])
        assert q is not None and q.get("ewb") is None and "_id" not in q

    def test_draft_ewb_persists(self, s):
        oid = self.ids["q"]
        ewb = {"status": "draft", "fromPin": "500001", "toPin": "560001", "distanceKm": 450, "vehicleNo": "TS09AB1234"}
        r = s.patch(f"{BASE_URL}/api/quotes/{oid}", json=_inv("INV-TESTEWB1", ewb))
        assert r.status_code == 200, r.text
        q = _get(s, oid)
        assert q["ewb"]["status"] == "draft" and q["ewb"]["distanceKm"] == 450 and q["ewb"]["vehicleNo"] == "TS09AB1234"

    def test_generated_ewb_persists(self, s):
        oid = self.ids["q"]
        ewb = {"status": "generated", "number": "123456789012", "fromPin": "500001", "toPin": "560001", "distanceKm": 450,
               "vehicleNo": "TS09AB1234", "generatedAt": "2026-01-10T10:00:00.000Z", "validUntil": "2026-01-13T18:29:59.000Z"}
        r = s.patch(f"{BASE_URL}/api/quotes/{oid}", json=_inv("INV-TESTEWB1", ewb))
        assert r.status_code == 200
        q = _get(s, oid)
        assert q["ewb"]["number"] == "123456789012" and q["ewb"]["validUntil"] == "2026-01-13T18:29:59.000Z"

    def test_patch_without_ewb_does_not_wipe(self, s):
        # Regression: editing invoice without sending ewb must keep stored EWB (partial update semantics)
        oid = self.ids["q"]
        body = _inv("INV-TESTEWB1")
        body["notes"] = "TEST edit"
        r = s.patch(f"{BASE_URL}/api/quotes/{oid}", json=body)
        assert r.status_code == 200
        q = _get(s, oid)
        assert q.get("ewb") and q["ewb"].get("number") == "123456789012", f"ewb wiped: {q.get('ewb')}"

    def test_cancel_ewb_persists(self, s):
        oid = self.ids["q"]
        ewb = {"status": "cancelled", "number": "123456789012", "cancelReason": "Duplicate", "cancelledAt": "2026-01-10T12:00:00.000Z"}
        r = s.patch(f"{BASE_URL}/api/quotes/{oid}", json=_inv("INV-TESTEWB1", ewb))
        assert r.status_code == 200
        q = _get(s, oid)
        assert q["ewb"]["status"] == "cancelled" and q["ewb"]["cancelReason"] == "Duplicate"

    def test_cleanup_delete(self, s):
        oid = self.ids.get("q")
        if not oid:
            pytest.skip("nothing created")
        r = s.delete(f"{BASE_URL}/api/quotes/{oid}")
        assert r.status_code in (200, 204), r.text
        assert _get(s, oid) is None
