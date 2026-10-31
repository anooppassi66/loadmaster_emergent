# Iteration 180: Customer ledgerName (GST Legal / Business name) + Quote billToLegalName persistence
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")


@pytest.fixture(scope="module")
def h():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    j = r.json()
    tok = j.get("token") or j.get("sessionToken")
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def _get(kind, oid, h):
    r = requests.get(f"{BASE_URL}/api/{kind}", headers=h)
    assert r.status_code == 200, r.text
    return next((x for x in _list(r) if x.get("id") == oid), None)


def _list(resp):
    d = resp.json()
    return d if isinstance(d, list) else d.get("items", [])


created = {}


# Customer CRUD with ledgerName
class TestCustomerLedgerName:
    def test_create_customer_with_ledger(self, h):
        cid = f"TESTcust{int(time.time())}"
        body = {"id": cid, "adminId": "mvrlsc83-iyunfoj", "name": "TEST_TwinsAPI", "phone": "", "gstin": "36CBWPA2030B1Z6",
                "ledgerName": "TEST LEGAL NAME PVT", "customerType": "gst"}
        r = requests.post(f"{BASE_URL}/api/customers", json=body, headers=h)
        assert r.status_code in (200, 201), r.text
        created["cid"] = cid
        d = _get("customers", cid, h)
        assert d is not None
        assert d["name"] == "TEST_TwinsAPI"
        assert d["ledgerName"] == "TEST LEGAL NAME PVT"
        assert "_id" not in d

    def test_update_ledger_keeps_name(self, h):
        cid = created["cid"]
        r = requests.patch(f"{BASE_URL}/api/customers/{cid}", json={"ledgerName": "TEST EDITED LEDGER"}, headers=h)
        assert r.status_code == 200, r.text
        d = _get("customers", cid, h)
        assert d["ledgerName"] == "TEST EDITED LEDGER"
        assert d["name"] == "TEST_TwinsAPI"

    def test_ledger_in_list_and_sync(self, h):
        cid = created["cid"]
        lst = _list(requests.get(f"{BASE_URL}/api/customers", headers=h))
        c = next((x for x in lst if x["id"] == cid), None)
        assert c and c["ledgerName"] == "TEST EDITED LEDGER"
        s = requests.get(f"{BASE_URL}/api/sync", params={"since": "2000-01-01T00:00:00Z"}, headers=h)
        assert s.status_code == 200, s.text
        sj = s.json()
        custs = sj.get("customers") or (sj.get("data") or {}).get("customers") or []
        c2 = next((x for x in custs if x.get("id") == cid), None)
        assert c2 is not None, f"customer not in sync payload keys={list(sj.keys())[:20]}"
        assert c2.get("ledgerName") == "TEST EDITED LEDGER"

    def test_clear_ledger(self, h):
        cid = created["cid"]
        r = requests.patch(f"{BASE_URL}/api/customers/{cid}", json={"ledgerName": "", "customerType": "non_gst"}, headers=h)
        assert r.status_code == 200
        d = _get("customers", cid, h)
        assert d.get("ledgerName") == ""
        assert d["name"] == "TEST_TwinsAPI"


# Quote with billToLegalName
class TestQuoteLegalName:
    def test_quote_legal_name_persist(self, h):
        qid = f"TESTq{int(time.time())}"
        body = {"id": qid, "adminId": "mvrlsc83-iyunfoj", "number": "TEST-INV-LN1", "documentType": "invoice", "status": "draft",
                "date": "2026-01-15", "customerId": created.get("cid"), "billToName": "TEST_TwinsAPI",
                "billToLegalName": "TEST LEGAL NAME PVT", "billToGstin": "36CBWPA2030B1Z6", "items": []}
        r = requests.post(f"{BASE_URL}/api/quotes", json=body, headers=h)
        assert r.status_code in (200, 201), r.text
        created["qid"] = qid
        d = _get("quotes", qid, h)
        assert d["billToName"] == "TEST_TwinsAPI"
        assert d["billToLegalName"] == "TEST LEGAL NAME PVT"
        r = requests.patch(f"{BASE_URL}/api/quotes/{qid}", json={"billToLegalName": "TEST L2"}, headers=h)
        assert r.status_code == 200, r.text
        d = _get("quotes", qid, h)
        assert d["billToLegalName"] == "TEST L2" and d["billToName"] == "TEST_TwinsAPI"


# GST lookup
def test_gst_lookup(h):
    r = requests.post(f"{BASE_URL}/api/gst/lookup", json={"gstin": "36CBWPA2030B1Z6"}, headers=h, timeout=40)
    print("gst lookup", r.status_code, r.text[:300])
    assert r.status_code == 200
    assert r.json().get("legalName")


def test_cleanup(h):
    if created.get("qid"):
        requests.delete(f"{BASE_URL}/api/quotes/{created['qid']}", headers=h)
        assert _get("quotes", created["qid"], h) is None
    if created.get("cid"):
        requests.delete(f"{BASE_URL}/api/customers/{created['cid']}", headers=h)
        assert _get("customers", created["cid"], h) is None
