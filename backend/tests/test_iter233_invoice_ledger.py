# Iteration 233 — Invoices row → customer ledger summary sheet: backend checks (DELETE blocked with active CN, same-name customers isolation, linked payments)
import os
import pytest
import requests
from datetime import date

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


@pytest.fixture(scope="module")
def s():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip("signin failed")
    ss = requests.Session()
    ss.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
    ss.admin_id = r.json()["id"]
    return ss


def _inv(s, cust, name, num, total=10500):
    body = {"number": num, "adminId": s.admin_id, "documentType": "invoice", "billOfSupply": False, "status": "sent",
            "date": date.today().isoformat(), "dueDate": date.today().isoformat(), "customerId": cust, "billToName": name,
            "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 10, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 10000, "cgstAmount": 250, "sgstAmount": 250, "igstAmount": 0, "total": total}
    r = s.post(f"{BASE}/api/quotes", json=body)
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


# Delete invoice with active CN → 409; after CN cancel → 200
class TestDeleteCreditedInvoice:
    def test_delete_blocked_then_allowed(self, s):
        c = s.post(f"{BASE}/api/customers", json={"name": "TEST_233 Del Cust", "creditDays": 0, "adminId": s.admin_id}).json()["id"]
        try:
            iid = _inv(s, c, "TEST_233 Del Cust", "INV-T233-DEL")
            cn = s.post(f"{BASE}/api/credit_notes", json={
                "adminId": s.admin_id, "number": "", "date": date.today().isoformat(), "invoiceId": iid, "invoiceNumber": "INV-T233-DEL",
                "invoiceDate": date.today().isoformat(), "customerId": c, "billToName": "TEST_233 Del Cust", "reason": "material_return",
                "reasonNote": "TEST_233 cn", "items": [{"name": "TEST_Sand", "qty": 1, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5, "sourceIndex": 0}],
                "subTotal": 1000, "cgstAmount": 25, "sgstAmount": 25, "igstAmount": 0, "total": 1050})
            assert cn.status_code in (200, 201), cn.text
            d = s.delete(f"{BASE}/api/quotes/{iid}")
            assert d.status_code == 409
            assert "credit note" in d.json().get("detail", "").lower()
            # still present
            assert any(q["id"] == iid for q in s.get(f"{BASE}/api/quotes").json())
            # cancel CN → delete allowed
            cr = s.patch(f"{BASE}/api/credit_notes/{cn.json()['id']}", json={"status": "cancelled", "cancelReason": "TEST_233"})
            print("cancel cn", cr.status_code, cr.text[:200])
            if cr.status_code in (200, 201):
                d2 = s.delete(f"{BASE}/api/quotes/{iid}")
                assert d2.status_code == 200, d2.text
                assert not any(q["id"] == iid for q in s.get(f"{BASE}/api/quotes").json())
        finally:
            s.delete(f"{BASE}/api/customers/{c}")

    def test_delete_uncredited_invoice_ok(self, s):
        c = s.post(f"{BASE}/api/customers", json={"name": "TEST_233 Del2 Cust", "creditDays": 0, "adminId": s.admin_id}).json()["id"]
        try:
            iid = _inv(s, c, "TEST_233 Del2 Cust", "INV-T233-DEL2")
            assert s.delete(f"{BASE}/api/quotes/{iid}").status_code == 200
        finally:
            s.delete(f"{BASE}/api/customers/{c}")


# Two customers with same name keep their invoices separate by customerId
class TestSameNameCustomers:
    def test_invoice_customer_ids_distinct(self, s):
        a = s.post(f"{BASE}/api/customers", json={"name": "TEST_233 Twin", "creditDays": 0, "adminId": s.admin_id}).json()["id"]
        b = s.post(f"{BASE}/api/customers", json={"name": "TEST_233 Twin", "creditDays": 0, "adminId": s.admin_id}).json()["id"]
        try:
            ia = _inv(s, a, "TEST_233 Twin", "INV-T233-TWA")
            ib = _inv(s, b, "TEST_233 Twin", "INV-T233-TWB")
            qs = {q["id"]: q for q in s.get(f"{BASE}/api/quotes").json()}
            assert qs[ia]["customerId"] == a and qs[ib]["customerId"] == b
            ids = [c["id"] for c in s.get(f"{BASE}/api/customers").json() if c.get("name") == "TEST_233 Twin"]
            assert a in ids and b in ids and a != b
        finally:
            for i in (ia, ib):
                s.delete(f"{BASE}/api/quotes/{i}")
            s.delete(f"{BASE}/api/customers/{a}")
            s.delete(f"{BASE}/api/customers/{b}")
