"""Iteration 72 — Trip expense validation (ge=0) on POST and PATCH,
and P&L-relevant data persistence of tripFuel/tripLoadingCharges/
tripOtherExpenses. Uses a throwaway adminId."""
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
        "customerName": "TEST_Customer72",
        "materialId": str(uuid.uuid4()),
        "materialName": "TEST_Material72",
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


class TestTripExpenseValidation:
    created: List[str] = []
    admin_id = f"TEST_exp72_{uuid.uuid4().hex[:8]}"

    @classmethod
    def teardown_class(cls):
        s = requests.Session()
        s.headers.update({"X-User-Id": RAVI_USER_ID})
        for tid in cls.created:
            try:
                s.delete(f"{BASE_URL}/api/trips/{tid}", timeout=10)
            except Exception:
                pass

    # POST negative fuel -> 422
    @pytest.mark.parametrize("field", ["tripFuel", "tripLoadingCharges", "tripOtherExpenses"])
    def test_post_negative_rejected(self, api, field):
        body = _mk_trip(self.admin_id, **{field: -5})
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        if r.status_code == 200:
            self.created.append(body["id"])
        assert r.status_code == 422, r.text
        assert _get(api, body["id"]) is None

    # POST zero allowed
    def test_post_zero_allowed(self, api):
        body = _mk_trip(self.admin_id, tripFuel=0, tripLoadingCharges=300, tripOtherExpenses=200)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        self.created.append(body["id"])
        g = _get(api, body["id"])
        assert g["tripFuel"] == 0 and g["tripLoadingCharges"] == 300 and g["tripOtherExpenses"] == 200

    # PATCH negative fuel -> should be 422 (PATCH takes raw dict)
    def test_patch_negative_rejected(self, api):
        tid = self.created[0]
        r = api.patch(f"{BASE_URL}/api/trips/{tid}", json={"tripFuel": -5}, timeout=20)
        g = _get(api, tid)
        print("PATCH negative status", r.status_code, "stored tripFuel", g.get("tripFuel"))
        assert r.status_code == 422, f"PATCH accepted negative tripFuel: {r.status_code} stored={g.get('tripFuel')}"

    # PATCH clear all -> null
    def test_patch_clear(self, api):
        tid = self.created[0]
        r = api.patch(
            f"{BASE_URL}/api/trips/{tid}",
            json={"tripFuel": None, "tripLoadingCharges": None, "tripOtherExpenses": None},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        g = _get(api, tid)
        assert g.get("tripFuel") is None and g.get("tripLoadingCharges") is None and g.get("tripOtherExpenses") is None
