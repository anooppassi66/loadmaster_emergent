# Credit Note Phase 3 — credit_note_refunds + GST month lock (iteration 184)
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
LOCK = "2025-06"


def _signin(phone, pin):
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}, r.json()


@pytest.fixture(scope="module")
def H():
    return _signin("6363636363", "2288")


@pytest.fixture(scope="module")
def DRV():
    return _signin("9000000017", "9017")[0]


def _inv(cid, iid, date, total=1050):
    return {"id": iid, "adminId": ADMIN_ID, "number": f"TEST-{iid[-10:]}", "documentType": "invoice",
            "status": "sent", "date": date, "customerId": cid, "billToName": "TEST_cust",
            "items": [{"name": "Sand", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "total": total}


def _cn(inv, date, total=210, sub=200):
    return {"adminId": ADMIN_ID, "number": "CN-900", "date": date, "invoiceId": inv["id"], "invoiceNumber": inv["number"],
            "customerId": inv["customerId"], "billToName": "TEST_cust", "reason": "Discount",
            "items": [], "subTotal": sub, "cgstAmount": (total - sub) / 2, "sgstAmount": (total - sub) / 2, "total": total}


@pytest.fixture(scope="module")
def setup(H):
    h, _ = H
    cust = {"id": f"TEST_cust_{TAG}", "adminId": ADMIN_ID, "name": f"TEST_CN3 Cust {TAG}"}
    assert requests.post(f"{BASE_URL}/api/customers", json=cust, headers=h).status_code == 200
    inv = _inv(cust["id"], f"TEST_inv_{TAG}", "2026-01-10")
    old = _inv(cust["id"], f"TEST_old_{TAG}", "2025-06-15")
    for i in (inv, old):
        r = requests.post(f"{BASE_URL}/api/quotes", json=i, headers=h)
        assert r.status_code == 200, r.text
    yield {"cust": cust, "inv": inv, "old": old}
    # always unlock + cleanup
    requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": "", "reason": "TEST cleanup"}, headers=h)
    mdb.business_settings.update_one({"_id": ADMIN_ID}, {"$set": {"gstLockedUntil": ""},
                                                         "$pull": {"gstLockHistory": {"reason": {"$regex": "^TEST"}}}})
    ids = [c["id"] for c in mdb.credit_notes.find({"customerId": cust["id"]})]
    mdb.credit_note_audit.delete_many({"creditNoteId": {"$in": ids}})
    mdb.credit_note_refunds.delete_many({"creditNoteId": {"$in": ids}})
    mdb.credit_notes.delete_many({"customerId": cust["id"]})
    mdb.quotes.delete_many({"customerId": cust["id"]})
    mdb.customers.delete_many({"id": cust["id"]})


# ---- Refunds ----
class TestRefunds:
    st = {}

    def test_create_cn(self, H, setup):
        h, _ = H
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup["inv"], "2026-01-15"), headers=h)
        assert r.status_code == 200, r.text
        TestRefunds.st["cn"] = r.json()

    def test_driver_403(self, DRV, setup):
        cn = TestRefunds.st["cn"]
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": cn["id"], "amount": 10, "date": "2026-01-16"}, headers=DRV)
        assert r.status_code == 403, r.text

    def test_missing_cn_409(self, H):
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": "nope", "amount": 10, "date": "2026-01-16"}, headers=H[0])
        assert r.status_code == 409

    def test_amount_zero_400(self, H):
        cn = TestRefunds.st["cn"]
        for a in (0, -5):
            r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                              json={"creditNoteId": cn["id"], "amount": a, "date": "2026-01-16"}, headers=H[0])
            assert r.status_code == 400, r.text

    def test_refund_ok_customer_copied(self, H, setup):
        cn = TestRefunds.st["cn"]
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": cn["id"], "amount": 150, "date": "2026-01-16", "method": "UPI",
                                "customerId": "WRONG", "adminId": "WRONG"}, headers=H[0])
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["customerId"] == setup["cust"]["id"] and d["adminId"] == ADMIN_ID and d["status"] == "active"
        assert "_id" not in d
        TestRefunds.st["rf"] = d

    def test_over_total_409(self, H):
        cn = TestRefunds.st["cn"]
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": cn["id"], "amount": 61, "date": "2026-01-16"}, headers=H[0])
        assert r.status_code == 409, r.text
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": cn["id"], "amount": 60, "date": "2026-01-16", "id": f"TEST_rf2_{TAG}"}, headers=H[0])
        assert r.status_code == 200, r.text
        TestRefunds.st["rf2"] = r.json()

    def test_sync_has_refunds(self, H):
        r = requests.get(f"{BASE_URL}/api/sync", headers=H[0])
        assert r.status_code == 200
        ids = [x["id"] for x in r.json().get("credit_note_refunds", [])]
        assert TestRefunds.st["rf"]["id"] in ids

    def test_delete_409(self, H):
        r = requests.delete(f"{BASE_URL}/api/credit_note_refunds/{TestRefunds.st['rf']['id']}", headers=H[0])
        assert r.status_code == 409

    def test_patch_edit_409_and_driver_403(self, H, DRV):
        rid = TestRefunds.st["rf"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_note_refunds/{rid}", json={"amount": 10}, headers=H[0])
        assert r.status_code == 409
        r = requests.patch(f"{BASE_URL}/api/credit_note_refunds/{rid}", json={"status": "cancelled", "amount": 10}, headers=H[0])
        assert r.status_code == 409
        r = requests.patch(f"{BASE_URL}/api/credit_note_refunds/{rid}", json={"status": "cancelled"}, headers=DRV)
        assert r.status_code in (403, 404), r.text

    def test_cancel_once_then_refund_room_frees(self, H):
        rid = TestRefunds.st["rf"]["id"]
        r = requests.patch(f"{BASE_URL}/api/credit_note_refunds/{rid}",
                           json={"status": "cancelled", "cancelReason": "TEST wrong"}, headers=H[0])
        assert r.status_code == 200 and r.json()["status"] == "cancelled"
        r = requests.patch(f"{BASE_URL}/api/credit_note_refunds/{rid}",
                           json={"status": "cancelled", "cancelReason": "again"}, headers=H[0])
        assert r.status_code == 409
        # 150 freed -> refund 150 again OK (60 active + 150 = 210)
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": TestRefunds.st["cn"]["id"], "amount": 150, "date": "2026-01-17"}, headers=H[0])
        assert r.status_code == 200, r.text

    def test_audit_rows(self, H):
        r = requests.get(f"{BASE_URL}/api/credit-notes/audit", params={"creditNoteId": TestRefunds.st["cn"]["id"]}, headers=H[0])
        assert r.status_code == 200
        acts = [x["action"] for x in r.json()]
        assert acts.count("refunded") == 3 and acts.count("refund_cancelled") == 1, acts
        rc = [x for x in r.json() if x["action"] == "refund_cancelled"][0]
        assert rc["details"]["amount"] == 150 and rc["details"]["cancelReason"] == "TEST wrong"

    def test_refund_on_cancelled_cn_409(self, H, setup):
        h = H[0]
        inv2 = _inv(setup["cust"]["id"], f"TEST_inv2_{TAG}", "2026-01-11")
        assert requests.post(f"{BASE_URL}/api/quotes", json=inv2, headers=h).status_code == 200
        cn = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(inv2, "2026-01-15"), headers=h).json()
        assert requests.patch(f"{BASE_URL}/api/credit_notes/{cn['id']}", json={"status": "cancelled", "cancelReason": "x"}, headers=h).status_code == 200
        r = requests.post(f"{BASE_URL}/api/credit_note_refunds",
                          json={"creditNoteId": cn["id"], "amount": 10, "date": "2026-01-16"}, headers=h)
        assert r.status_code == 409


# ---- GST lock ----
class TestGstLock:
    st = {}

    def test_driver_403(self, DRV):
        r = requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": LOCK}, headers=DRV)
        assert r.status_code == 403

    def test_invalid_month_400(self, H, setup):
        for bad in ("2025-13", "2025-6", "June", "2025-06-01"):
            r = requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": bad}, headers=H[0])
            assert r.status_code == 400, bad

    def test_cn_on_old_before_lock(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup["old"], "2025-06-20", 105, 100), headers=H[0])
        assert r.status_code == 200, r.text
        TestGstLock.st["oldcn"] = r.json()

    def test_set_lock(self, H):
        r = requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": LOCK, "reason": "TEST filed"}, headers=H[0])
        assert r.status_code == 200, r.text
        g = requests.get(f"{BASE_URL}/api/business-settings", headers=H[0]).json()
        assert g["gstLockedUntil"] == LOCK
        last = g["gstLockHistory"][-1]
        assert last["to"] == LOCK and last["by"] == ADMIN_ID and last["at"]

    def test_unlock_without_reason_400(self, H):
        for v in ("", "2025-05"):
            r = requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": v, "reason": "  "}, headers=H[0])
            assert r.status_code == 400, v

    def test_create_locked_invoice_409(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/quotes", json=_inv(setup["cust"]["id"], f"TEST_lk_{TAG}", "2025-06-30"), headers=H[0])
        assert r.status_code == 409 and "GST period locked" in r.text
        r = requests.post(f"{BASE_URL}/api/quotes", json=_inv(setup["cust"]["id"], f"TEST_lk2_{TAG}", "2025-03-01"), headers=H[0])
        assert r.status_code == 409

    def test_create_open_month_ok_and_quote_unaffected(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/quotes", json=_inv(setup["cust"]["id"], f"TEST_ok_{TAG}", "2025-07-01"), headers=H[0])
        assert r.status_code == 200, r.text
        q = _inv(setup["cust"]["id"], f"TEST_q_{TAG}", "2025-06-10")
        q["documentType"] = "quote"
        r = requests.post(f"{BASE_URL}/api/quotes", json=q, headers=H[0])
        assert r.status_code == 200, r.text

    def test_create_locked_cn_409(self, H, setup):
        r = requests.post(f"{BASE_URL}/api/credit_notes", json=_cn(setup["old"], "2025-06-25", 10, 9), headers=H[0])
        assert r.status_code == 409 and "GST period locked" in r.text

    def test_edit_locked_invoice(self, H, setup):
        oid = setup["old"]["id"]
        r = requests.patch(f"{BASE_URL}/api/quotes/{oid}", json={"billToName": "TEST changed"}, headers=H[0])
        assert r.status_code == 409
        r = requests.patch(f"{BASE_URL}/api/quotes/{oid}", json={"attachments": [{"uri": "x", "name": "pod"}]}, headers=H[0])
        assert r.status_code == 200, r.text
        r = requests.patch(f"{BASE_URL}/api/quotes/{oid}", json={"status": "paid"}, headers=H[0])
        assert r.status_code == 200, r.text
        r = requests.patch(f"{BASE_URL}/api/quotes/{oid}", json={"voided": True, "voidReason": "x"}, headers=H[0])
        assert r.status_code == 409
        # moving an open invoice INTO the locked month
        r = requests.patch(f"{BASE_URL}/api/quotes/{setup['inv']['id']}", json={"date": "2025-06-01"}, headers=H[0])
        assert r.status_code == 409

    def test_cancel_locked_cn_409(self, H):
        r = requests.patch(f"{BASE_URL}/api/credit_notes/{TestGstLock.st['oldcn']['id']}",
                           json={"status": "cancelled", "cancelReason": "x"}, headers=H[0])
        assert r.status_code == 409

    def test_quote_converted_to_invoice_in_locked_month(self, H, setup):
        # A quote dated in a locked month converted to an invoice should be blocked
        r = requests.patch(f"{BASE_URL}/api/quotes/TEST_q_{TAG}", json={"documentType": "invoice"}, headers=H[0])
        TestGstLock.st["convert_status"] = r.status_code
        assert r.status_code == 409, f"conversion allowed: {r.status_code}"

    def test_unlock_with_reason(self, H):
        r = requests.post(f"{BASE_URL}/api/business-settings/gst-lock", json={"lockedUntil": "", "reason": "TEST amend"}, headers=H[0])
        assert r.status_code == 200
        g = requests.get(f"{BASE_URL}/api/business-settings", headers=H[0]).json()
        assert g["gstLockedUntil"] == "" and g["gstLockHistory"][-1]["reason"] == "TEST amend"
        assert g["gstLockHistory"][-1]["from"] == LOCK
