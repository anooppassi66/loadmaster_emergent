# Credit Note Phase 1 — /api/credit_notes CRUD rules (iteration 181+182 retest)
import os
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")

ENV = {}
for line in open("/app/backend/.env"):
    if "=" in line:
        k, v = line.strip().split("=", 1)
        ENV[k] = v.strip('"')
mdb = MongoClient(ENV["MONGO_URL"])[ENV["DB_NAME"]]

ADMIN_ID = "mvrlsc83-iyunfoj"
TAG = uuid.uuid4().hex[:6]


def _signin(phone, pin):
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["sessionToken"], "X-User-Id": r.json()["id"]}


@pytest.fixture(scope="module")
def H():
    return _signin("6363636363", "2288")


@pytest.fixture(scope="module")
def setup(H):
    cust = {"id": f"TEST_cust_{TAG}", "adminId": ADMIN_ID, "name": f"TEST_CN Cust {TAG}"}
    r = requests.post(f"{BASE_URL}/api/customers", json=cust, headers=H)
    assert r.status_code == 200, r.text
    inv = {
        "id": f"TEST_inv_{TAG}", "adminId": ADMIN_ID, "number": f"TEST-INV-{TAG}", "documentType": "invoice",
        "status": "sent", "date": "2026-01-10", "customerId": cust["id"], "billToName": cust["name"],
        "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
        "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050,
    }
    r = requests.post(f"{BASE_URL}/api/quotes", json=inv, headers=H)
    assert r.status_code == 200, r.text
    void = dict(inv, id=f"TEST_void_{TAG}", number=f"TEST-VINV-{TAG}", voided=True)
    requests.post(f"{BASE_URL}/api/quotes", json=void, headers=H)
    mdb.quotes.update_one({"id": void["id"]}, {"$set": {"voided": True}})  # Quote model drops `voided` on create
    yield {"cust": cust, "inv": inv, "void": void}
    _ids = [c["id"] for c in mdb.credit_notes.find({"invoiceId": {"$in": [inv["id"], void["id"]]}})]
    mdb.credit_note_audit.delete_many({"creditNoteId": {"$in": _ids}})
    mdb.credit_notes.delete_many({"invoiceId": {"$in": [inv["id"], void["id"]]}})
    mdb.quotes.delete_many({"id": {"$in": [inv["id"], void["id"]]}})
    mdb.customers.delete_many({"id": cust["id"]})


def _cn(setup, total, number="CN-001", **kw):
    inv = setup["inv"]
    d = {
        "adminId": ADMIN_ID, "number": number, "date": "2026-01-15", "invoiceId": inv["id"],
        "invoiceNumber": inv["number"], "customerId": inv["customerId"], "billToName": inv["billToName"],
        "reason": "discount", "items": [], "subTotal": round(total / 1.05, 2),
        "cgstAmount": 0, "sgstAmount": 0, "total": total,
    }
    d.update(kw)
    return d


class TestCreditNotes:
    state = {}

    def test_create_cn_admin(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 300), headers=H)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["number"].startswith("CN-") and d["total"] == 300 and d["status"] == "active"
        assert "_id" not in d
        TestCreditNotes.state["cn1"] = d
        rows = requests.get(f"{BASE_URL}/api/credit_notes", headers=H).json()
        assert any(x["id"] == d["id"] for x in rows)

    def test_duplicate_number_renumbered(self, H, setup):
        first = TestCreditNotes.state["cn1"]["number"]
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 100, number=first), headers=H)
        assert r.status_code == 200, r.text
        n2 = r.json()["number"]
        assert n2 != first and n2.startswith("CN-")
        assert int(n2.split("-")[1]) > int(first.split("-")[1])  # next free serial (data-independent)
        TestCreditNotes.state["cn2"] = r.json()

    def test_over_credit_409(self, H, setup):
        # 300 + 100 already; invoice total 1050 -> 651 exceeds
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 651, number="CN-999"), headers=H)
        assert r.status_code == 409, r.text

    def test_zero_total_400(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 0), headers=H)
        assert r.status_code == 400, r.text

    def test_missing_invoice_409(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 10, invoiceId="nope_xyz"), headers=H)
        assert r.status_code == 409, r.text

    def test_void_invoice_409(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 10, invoiceId=setup["void"]["id"]), headers=H)
        assert r.status_code == 409, r.text

    def test_driver_403(self, setup):
        Hd = _signin("9000000017", "9017")
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 10), headers=Hd)
        assert r.status_code == 403, r.text

    def test_bearer_only_admin_allowed(self, H, setup):
        # Admin with a valid Bearer token but no X-User-Id header should still be allowed
        h = {"Authorization": H["Authorization"]}
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 0.25, number=""), headers=h)
        if r.status_code == 200:
            mdb.credit_notes.delete_one({"id": r.json()["id"]})
        assert r.status_code == 200, f"admin bearer-only rejected: {r.status_code} {r.text}"

    def test_driver_spoof_xuserid_blocked(self, setup):
        Hd = _signin("9000000017", "9017")
        Hd["X-User-Id"] = ADMIN_ID  # spoof admin id with driver's token
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 0.25, number=""), headers=Hd)
        if r.status_code == 200:
            mdb.credit_notes.delete_one({"id": r.json()["id"]})
        assert r.status_code == 403, f"driver spoofing X-User-Id created CN: {r.status_code}"

    def test_patch_edit_blocked_409(self, H):
        cid = TestCreditNotes.state["cn1"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}", json={"total": 1}, headers=H)
        assert r.status_code == 409, r.text

    def test_delete_blocked_409(self, H):
        cid = TestCreditNotes.state["cn1"]["id"]
        r = requests.delete(f"{BASE_URL}/api/credit_notes/{cid}", headers=H)
        assert r.status_code == 409, r.text

    def test_cancel_then_recancel(self, H, setup):
        cid = TestCreditNotes.state["cn1"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}",
                           json={"status": "cancelled", "cancelReason": "TEST wrong"}, headers=H)
        assert r.status_code == 200, r.text
        row = mdb.credit_notes.find_one({"id": cid})
        assert row["status"] == "cancelled" and row["cancelReason"] == "TEST wrong"
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}", json={"status": "cancelled"}, headers=H)
        assert r.status_code == 409

    def test_cancelled_frees_remaining_and_number_not_reused(self, H, setup):
        # only cn2 (100) active now -> 950 left
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 950, number=""), headers=H)
        assert r.status_code == 200, r.text
        n3 = r.json()["number"]
        assert n3 not in (TestCreditNotes.state["cn1"]["number"], TestCreditNotes.state["cn2"]["number"])
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 1, number="CN-998"), headers=H)
        assert r.status_code == 409  # fully credited

    def test_invoice_unchanged(self, H, setup):
        q = mdb.quotes.find_one({"id": setup["inv"]["id"]})
        assert q["total"] == 1050 and q["items"][0]["qty"] == 10 and q.get("status") == "sent"

    def test_sync_returns_credit_notes(self, H):
        r = requests.get(f"{BASE_URL}/api/sync", headers=H)
        assert r.status_code == 200, r.text
        cns = r.json().get("credit_notes")
        assert isinstance(cns, list)
        assert any(x["id"] == TestCreditNotes.state["cn2"]["id"] for x in cns)

    def test_create_without_adminId_visible(self, H, setup):
        # adminId omitted by client — is it stamped from the session?
        d = _cn(setup, 0.5)
        d.pop("adminId")
        cancelled_id = None
        # free room: cancel the 950 CN first
        rows = [x for x in mdb.credit_notes.find({"invoiceId": setup["inv"]["id"], "status": "active", "total": 950})]
        for x in rows:
            requests.patch(f"{BASE_URL}/api/credit_notes/{x['id']}", json={"status": "cancelled", "cancelReason": "t"}, headers=H)
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=d, headers=H)
        assert r.status_code == 200, r.text
        assert r.json().get("adminId") == ADMIN_ID, f"adminId not stamped: {r.json().get('adminId')}"

    # --- iteration 182: retest of fixes ---
    def test_patch_non_cancel_status_409(self, H):
        cid = TestCreditNotes.state["cn2"]["id"]
        for st in ("active", "foo"):
            r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}", json={"status": st}, headers=H)
            assert r.status_code == 409, f"{st}: {r.status_code} {r.text}"
        assert mdb.credit_notes.find_one({"id": cid})["status"] == "active"

    def test_patch_driver_403(self, setup):
        Hd = _signin("9000000017", "9017")
        Hd["X-User-Id"] = ADMIN_ID
        cid = TestCreditNotes.state["cn2"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}", json={"status": "cancelled", "cancelReason": "x"}, headers=Hd)
        assert r.status_code == 403, r.text
        assert mdb.credit_notes.find_one({"id": cid})["status"] == "active"

    def test_patch_bearer_only_admin_cancel(self, H):
        cid = TestCreditNotes.state["cn2"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}", json={"status": "cancelled", "cancelReason": "TEST bearer"},
                           headers={"Authorization": H["Authorization"]})
        assert r.status_code == 200, r.text
        assert mdb.credit_notes.find_one({"id": cid})["status"] == "cancelled"

    def test_admin_id_forced_from_session(self, H, setup):
        d = _cn(setup, 0.3, number="", adminId="mvpgacy8-d5hi7ao")
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=d, headers=H)
        assert r.status_code == 200, r.text
        assert r.json()["adminId"] == ADMIN_ID
        assert mdb.credit_notes.find_one({"id": r.json()["id"]})["adminId"] == ADMIN_ID

    def test_cross_tenant_invoice_409(self, H, setup):
        other = dict(setup["inv"], id=f"TEST_xinv_{TAG}", number=f"TEST-XINV-{TAG}", adminId="mvpgacy8-d5hi7ao")
        mdb.quotes.insert_one(dict(other))
        try:
            r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 5, number="", invoiceId=other["id"]), headers=H)
            assert r.status_code == 409, r.text
        finally:
            mdb.quotes.delete_one({"id": other["id"]})
            mdb.credit_notes.delete_many({"invoiceId": other["id"]})

    def test_unauthenticated_403(self, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup, 0.1, number=""), headers={"X-User-Id": ADMIN_ID})
        assert r.status_code in (401, 403), r.text
