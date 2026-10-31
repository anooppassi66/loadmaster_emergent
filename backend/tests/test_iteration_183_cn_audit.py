# Credit Note Phase 2 — credit_note_audit trail + GET /api/credit-notes/audit (iteration 183)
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
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}, r.json()


@pytest.fixture(scope="module")
def H():
    return _signin("6363636363", "2288")


@pytest.fixture(scope="module")
def setup(H):
    h, _ = H
    cust = {"id": f"TEST_cust_{TAG}", "adminId": ADMIN_ID, "name": f"TEST_CN Cust {TAG}"}
    assert requests.post(f"{BASE_URL}/api/customers", json=cust, headers=h).status_code == 200
    inv = {
        "id": f"TEST_inv_{TAG}", "adminId": ADMIN_ID, "number": f"TEST-INV-{TAG}", "documentType": "invoice",
        "status": "sent", "date": "2026-01-10", "customerId": cust["id"], "billToName": cust["name"],
        "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
        "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050,
    }
    assert requests.post(f"{BASE_URL}/api/quotes", json=inv, headers=h).status_code == 200
    yield {"cust": cust, "inv": inv}
    ids = [c["id"] for c in mdb.credit_notes.find({"invoiceId": inv["id"]})]
    mdb.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    mdb.credit_notes.delete_many({"invoiceId": inv["id"]})
    mdb.quotes.delete_many({"id": inv["id"]})
    mdb.customers.delete_many({"id": cust["id"]})


class TestCnAudit:
    st = {}

    def test_create_writes_audit(self, H, setup):
        h, me = H
        inv = setup["inv"]
        cn = {"adminId": ADMIN_ID, "number": "CN-001", "date": "2026-01-15", "invoiceId": inv["id"], "invoiceNumber": inv["number"],
              "customerId": inv["customerId"], "billToName": inv["billToName"], "reason": "rate difference",
              "items": [], "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=cn, headers=h)
        assert r.status_code == 200, r.text
        TestCnAudit.st["cn"] = r.json()
        rows = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": r.json()["id"]}, headers=h)
        assert rows.status_code == 200, rows.text
        data = rows.json()
        assert len(data) == 1 and data[0]["action"] == "created"
        assert data[0]["byName"] == me["name"] and data[0]["role"] == "admin" and data[0]["at"]
        assert data[0]["details"] == {"total": 210, "reason": "rate difference", "invoiceNumber": inv["number"]}
        assert "_id" not in data[0]

    def test_idempotent_replay_no_duplicate_audit(self, H, setup):
        h, _ = H
        cn = TestCnAudit.st["cn"]
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=cn, headers=h)
        assert r.status_code == 200, r.text
        data = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": cn["id"]}, headers=h).json()
        assert len(data) == 1

    def test_rejected_patch_no_audit(self, H, setup):
        h, _ = H
        cn = TestCnAudit.st["cn"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cn['id']}", json={"reason": "x"}, headers=h)
        assert r.status_code == 409
        data = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": cn["id"]}, headers=h).json()
        assert len(data) == 1

    def test_cancel_writes_audit_sorted(self, H, setup):
        h, me = H
        cn = TestCnAudit.st["cn"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cn['id']}",
                           json={"status": "cancelled", "cancelReason": "TEST wrong amount"}, headers=h)
        assert r.status_code == 200, r.text
        data = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": cn["id"]}, headers=h).json()
        assert [d["action"] for d in data] == ["created", "cancelled"]
        assert data[0]["at"] <= data[1]["at"]
        assert data[1]["details"] == {"cancelReason": "TEST wrong amount"} and data[1]["byName"] == me["name"]

    def test_second_cancel_409_no_audit(self, H, setup):
        h, _ = H
        cn = TestCnAudit.st["cn"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cn['id']}", json={"status": "cancelled"}, headers=h)
        assert r.status_code == 409
        data = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": cn["id"]}, headers=h).json()
        assert len(data) == 2

    def test_unknown_id_404(self, H):
        h, _ = H
        r = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": "nope_" + TAG}, headers=h)
        assert r.status_code == 404

    def test_other_tenant_404(self, setup):
        h2, _ = _signin("9666505054", "2288")
        r = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": TestCnAudit.st["cn"]["id"]}, headers=h2)
        assert r.status_code == 404, r.text

    def test_no_session_401(self):
        r = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": TestCnAudit.st["cn"]["id"]})
        assert r.status_code == 401

    def test_missing_param_422(self, H):
        h, _ = H
        r = requests.get(f"{BASE_URL}/api/credit-notes/audit", headers=h)
        assert r.status_code == 422
