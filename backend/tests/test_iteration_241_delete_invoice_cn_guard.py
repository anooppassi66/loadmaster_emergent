# Delete Invoice Guard (iteration 241) — invoice with active CN can't be deleted (409); after CN cancel, delete works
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
REAL_INV_ID = "inv-mvz46dgw"  # INV-083 with active CN-189 (real data — never mutated)


def _signin(phone, pin):
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}


@pytest.fixture(scope="module")
def H():
    return _signin("6363636363", "2288")


def _inv(cid, iid):
    return {"id": iid, "adminId": ADMIN_ID, "number": f"TEST-{iid[-10:]}", "documentType": "invoice",
            "status": "sent", "date": "2026-01-20", "customerId": cid, "billToName": "TEST_cust",
            "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": 1050}


def _cn(inv):
    return {"adminId": ADMIN_ID, "number": "CN-990", "date": "2026-01-21", "invoiceId": inv["id"],
            "invoiceNumber": inv["number"], "customerId": inv["customerId"], "billToName": "TEST_cust",
            "reason": "Discount", "items": [], "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}


@pytest.fixture(scope="module")
def setup(H):
    cust = {"id": f"TEST_cust_{TAG}", "adminId": ADMIN_ID, "name": f"TEST_DelGuard {TAG}"}
    assert requests.post(f"{BASE_URL}/api/customers", json=cust, headers=H).status_code == 200
    a = _inv(cust["id"], f"TEST_invA_{TAG}")  # gets a CN
    b = _inv(cust["id"], f"TEST_invB_{TAG}")  # no CN
    for i in (a, b):
        r = requests.post(f"{BASE_URL}/api/quotes", json=i, headers=H)
        assert r.status_code == 200, r.text
    yield {"cust": cust, "a": a, "b": b}
    ids = [c["id"] for c in mdb.credit_notes.find({"customerId": cust["id"]})]
    mdb.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    mdb.credit_notes.delete_many({"customerId": cust["id"]})
    mdb.quotes.delete_many({"customerId": cust["id"]})
    mdb.customers.delete_many({"id": cust["id"]})


def _row(iid):
    return mdb.quotes.find_one({"id": iid}, {"_id": 0, "deleted": 1})


class TestDeleteGuard:
    st = {}

    def test_real_inv083_delete_blocked_409(self, H):
        cn = mdb.credit_notes.find_one({"invoiceId": REAL_INV_ID, "status": {"$ne": "cancelled"}})
        if not cn:
            pytest.skip("INV-083 has no active CN anymore")
        r = requests.delete(f"{BASE_URL}/api/quotes/{REAL_INV_ID}", headers=H)
        assert r.status_code == 409, r.text
        assert "active credit notes" in r.json()["detail"]
        assert not (_row(REAL_INV_ID) or {}).get("deleted")

    def test_create_cn_then_delete_blocked(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup["a"]), headers=H)
        assert r.status_code == 200, r.text
        TestDeleteGuard.st["cn"] = r.json()
        r = requests.delete(f"{BASE_URL}/api/quotes/{setup['a']['id']}", headers=H)
        assert r.status_code == 409, r.text
        assert "cancel them first" in r.json()["detail"]
        assert not _row(setup["a"]["id"]).get("deleted")

    def test_cancel_cn_then_delete_allowed(self, H, setup):
        cid = TestDeleteGuard.st["cn"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{cid}",
                           json={"status": "cancelled", "cancelReason": "TEST guard"}, headers=H)
        assert r.status_code == 200, r.text
        assert mdb.credit_notes.find_one({"id": cid})["status"] == "cancelled"
        r = requests.delete(f"{BASE_URL}/api/quotes/{setup['a']['id']}", headers=H)
        assert r.status_code == 200, r.text
        assert r.json() == {"ok": True}
        assert _row(setup["a"]["id"])["deleted"] is True
        lst = requests.get(f"{BASE_URL}/api/quotes", headers=H).json()
        assert setup["a"]["id"] not in [q["id"] for q in (lst if isinstance(lst, list) else lst.get("items", []))]

    def test_invoice_without_cn_delete_allowed(self, H, setup):
        r = requests.delete(f"{BASE_URL}/api/quotes/{setup['b']['id']}", headers=H)
        assert r.status_code == 200, r.text
        assert _row(setup["b"]["id"])["deleted"] is True

    def test_credit_note_delete_still_409(self, H, setup):
        r = requests.delete(f"{BASE_URL}/api/credit_notes/{TestDeleteGuard.st['cn']['id']}", headers=H)
        assert r.status_code == 409
