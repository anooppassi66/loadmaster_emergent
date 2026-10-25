"""Iteration 71 — Per-trip expenses (tripFuel / tripLoadingCharges /
tripOtherExpenses) on the Trip model. Used only for Net Profit; must NOT
create rows in the expenses ledger. Uses a throwaway adminId."""
import os
import uuid
from typing import List

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
RAVI_USER_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json", "X-User-Id": RAVI_USER_ID})
    return s


def _mk_trip(admin_id: str, **extra) -> dict:
    body = {
        "id": str(uuid.uuid4()),
        "adminId": admin_id,
        "customerId": str(uuid.uuid4()),
        "customerName": "TEST_Customer",
        "materialId": str(uuid.uuid4()),
        "materialName": "TEST_Material",
        "date": "2026-01-15",
        "quantity": 23.9,
        "rate": 700,
        "amount": 16730,
        "purchaseQuantity": 23.9,
        "purchaseRate": 550,
        "createdAt": "2026-01-15T10:00:00Z",
    }
    body.update(extra)
    return body


def _get(api, tid):
    r = api.get(f"{BASE_URL}/api/trips", timeout=20)
    assert r.status_code == 200
    for row in r.json():
        if row.get("id") == tid:
            return row
    return None


class TestTripExpenses:
    created: List[str] = []
    admin_id = f"TEST_exp_{uuid.uuid4().hex[:10]}"

    @classmethod
    def teardown_class(cls):
        s = requests.Session()
        s.headers.update({"X-User-Id": RAVI_USER_ID})
        for tid in cls.created:
            try:
                s.delete(f"{BASE_URL}/api/trips/{tid}", timeout=10)
            except Exception:
                pass

    # Create with expenses -> persisted
    def test_create_with_expenses(self, api):
        exp_before = api.get(f"{BASE_URL}/api/expenses", timeout=20).json()
        body = _mk_trip(self.admin_id, tripFuel=1000, tripLoadingCharges=300, tripOtherExpenses=200)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        self.created.append(d["id"])
        assert d["tripFuel"] == 1000 and d["tripLoadingCharges"] == 300 and d["tripOtherExpenses"] == 200
        g = _get(api, d["id"])
        assert g and g["tripFuel"] == 1000 and g["tripLoadingCharges"] == 300 and g["tripOtherExpenses"] == 200
        assert "_id" not in g
        exp_after = api.get(f"{BASE_URL}/api/expenses", timeout=20).json()
        assert len(exp_after) == len(exp_before), "trip expenses leaked into expenses ledger"

    # Create without expenses -> null
    def test_create_without_expenses(self, api):
        body = _mk_trip(self.admin_id)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        self.created.append(d["id"])
        assert d.get("tripFuel") is None and d.get("tripLoadingCharges") is None and d.get("tripOtherExpenses") is None

    # PATCH update/clear expenses -> persisted
    def test_patch_expenses(self, api):
        tid = self.created[0]
        r = api.patch(f"{BASE_URL}/api/trips/{tid}", json={"tripFuel": 1500, "tripOtherExpenses": None}, timeout=20)
        assert r.status_code == 200, r.text
        g = _get(api, tid)
        assert g["tripFuel"] == 1500
        assert g["tripLoadingCharges"] == 300
        assert g.get("tripOtherExpenses") is None

    # Invalid type -> 422
    def test_invalid_expense_type(self, api):
        body = _mk_trip(self.admin_id, tripFuel="abc")
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 422, r.text

    # Delete -> gone from list
    def test_delete(self, api):
        tid = self.created[1]
        r = api.delete(f"{BASE_URL}/api/trips/{tid}", timeout=20)
        assert r.status_code == 200, r.text
        assert _get(api, tid) is None
