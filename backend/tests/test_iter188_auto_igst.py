# Iteration 188 — Auto IGST: Quote / CreditNote igstAmount + igstPct persistence
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
ADMIN_ID = "mvrlsc83-iyunfoj"  # Task (GSTIN 36… → Telangana home state)
CUST_ID = "mvw3w5u6-lr6v9h2"  # Twins Canduer


@pytest.fixture(scope="module")
def s():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"login failed {r.status_code}")
    ss = requests.Session()
    ss.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
    return ss


def _inv(num, igst):
    items = [{"name": "TEST_Sand", "hsn": "25051011", "qty": 10, "rate": 1000,
              "cgstPct": 0 if igst else 2.5, "sgstPct": 0 if igst else 2.5, **({"igstPct": 5} if igst else {})}]
    return {"number": num, "adminId": ADMIN_ID, "documentType": "invoice", "billOfSupply": False, "status": "draft",
            "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": CUST_ID,
            "billToName": "Twins Canduer", "placeOfSupply": "Karnataka (29)" if igst else "Telangana (36)",
            "items": items, "subTotal": 10000, "cgstAmount": 0 if igst else 250, "sgstAmount": 0 if igst else 250,
            "igstAmount": 500 if igst else 0, "total": 10500}


def _get(s, coll, oid):
    return next((x for x in s.get(f"{BASE_URL}/api/{coll}").json() if x["id"] == oid), None)


class TestAutoIgst:
    ids = {}

    def test_create_igst_invoice_persists(self, s):
        r = s.post(f"{BASE_URL}/api/quotes", json=_inv("INV-TESTIGST1", True))
        assert r.status_code == 200, r.text
        TestAutoIgst.ids["q"] = r.json()["id"]
        q = _get(s, "quotes", r.json()["id"])
        assert q["igstAmount"] == 500 and q["cgstAmount"] == 0 and q["sgstAmount"] == 0
        assert q["items"][0]["igstPct"] == 5 and q["items"][0]["cgstPct"] == 0
        assert q["placeOfSupply"] == "Karnataka (29)" and q["total"] == 10500

    def test_switch_back_to_intra(self, s):
        oid = TestAutoIgst.ids["q"]
        body = _inv("INV-TESTIGST1", False)
        r = s.patch(f"{BASE_URL}/api/quotes/{oid}", json=body)
        assert r.status_code == 200, r.text
        q = _get(s, "quotes", oid)
        assert q["igstAmount"] == 0 and q["cgstAmount"] == 250 and q["sgstAmount"] == 250
        assert not q["items"][0].get("igstPct")

    def test_igst_default_zero_when_omitted(self, s):
        body = _inv("INV-TESTIGST2", False)
        body.pop("igstAmount")
        r = s.post(f"{BASE_URL}/api/quotes", json=body)
        assert r.status_code == 200
        TestAutoIgst.ids["q2"] = r.json()["id"]
        assert r.json()["igstAmount"] == 0

    def test_credit_note_igst_persists(self, s):
        oid = TestAutoIgst.ids["q"]
        s.patch(f"{BASE_URL}/api/quotes/{oid}", json=_inv("INV-TESTIGST1", True))
        cn = {"number": "CN-TESTIGST1", "adminId": ADMIN_ID, "date": time.strftime("%Y-%m-%d"), "invoiceId": oid, "invoiceNumber": "INV-TESTIGST1",
              "customerId": CUST_ID, "billOfSupply": False, "billToName": "Twins Canduer", "placeOfSupply": "Karnataka (29)",
              "reason": "discount", "items": [{"name": "Discount", "hsn": "25051011", "qty": 1, "rate": 1000, "cgstPct": 0, "sgstPct": 0, "igstPct": 5}],
              "subTotal": 1000, "cgstAmount": 0, "sgstAmount": 0, "igstAmount": 50, "total": 1050, "status": "active"}
        r = s.post(f"{BASE_URL}/api/credit_notes", json=cn)
        assert r.status_code == 200, r.text
        TestAutoIgst.ids["cn"] = r.json()["id"]
        c = _get(s, "credit_notes", r.json()["id"])
        assert c["igstAmount"] == 50 and c["cgstAmount"] == 0 and c["items"][0]["igstPct"] == 5

    def test_cleanup(self, s):
        if "cn" in self.ids:
            # CNs can't be deleted via API (409 "cancel it instead") → hard-delete test row in DB
            assert s.delete(f"{BASE_URL}/api/credit_notes/{self.ids['cn']}").status_code == 409
            import pymongo
            from dotenv import load_dotenv
            load_dotenv("/app/backend/.env")
            db = pymongo.MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
            db.credit_notes.delete_one({"id": self.ids["cn"]})
            assert _get(s, "credit_notes", self.ids["cn"]) is None
        for k in ("q", "q2"):
            if k in self.ids:
                assert s.delete(f"{BASE_URL}/api/quotes/{self.ids[k]}").status_code == 200
                assert _get(s, "quotes", self.ids[k]) is None
