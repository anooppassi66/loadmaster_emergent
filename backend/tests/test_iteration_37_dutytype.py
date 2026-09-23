"""Iteration 37: dutyType persistence round-trip (24h duty fix).

Bug: dutyType was dropped in two places — frontend store.ts addDriver/
updateDriver input types, and backend Driver pydantic model — so a
24-hours-duty driver showed '÷ 30' instead of '÷ 15' per-day rate.
These tests verify POST/PATCH /api/drivers persist dutyType and that
/api/sync returns it (multi-device round-trip).
"""
import os
import uuid

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")

TEST_ID = f"TEST_duty_{uuid.uuid4().hex[:12]}"


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    yield s
    # Cleanup: soft-delete any leftover test driver
    try:
        s.delete(f"{BASE_URL}/api/drivers/{TEST_ID}", timeout=15)
    except Exception:
        pass


class TestDutyTypePersistence:
    """CRUD + sync round-trip for driver dutyType field."""

    def test_create_driver_with_24h_duty(self, client):
        r = client.post(f"{BASE_URL}/api/drivers", json={
            "id": TEST_ID,
            "name": "TEST_DutyType",
            "phone": "9000000001",
            "driverType": "salaried",
            "dutyType": "24h",
            "monthlySalary": 20000,
        }, timeout=15)
        assert r.status_code in (200, 201), r.text
        data = r.json()
        assert data["dutyType"] == "24h", f"dutyType not persisted: {data}"
        assert "_id" not in data

    def test_get_driver_verify_24h_persisted(self, client):
        r = client.get(f"{BASE_URL}/api/drivers", timeout=15)
        assert r.status_code == 200
        d = next((x for x in r.json() if x["id"] == TEST_ID), None)
        assert d is not None, "driver not found in list"
        assert d["dutyType"] == "24h"
        assert d["monthlySalary"] == 20000

    def test_patch_duty_to_day(self, client):
        r = client.patch(f"{BASE_URL}/api/drivers/{TEST_ID}",
                         json={"dutyType": "day"}, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["dutyType"] == "day"

    def test_get_driver_verify_day_persisted(self, client):
        r = client.get(f"{BASE_URL}/api/drivers", timeout=15)
        d = next((x for x in r.json() if x["id"] == TEST_ID), None)
        assert d and d["dutyType"] == "day"

    def test_patch_duty_back_to_24h_and_verify_sync(self, client):
        # PATCH back to 24h — this is the exact user flow (edit driver)
        r = client.patch(f"{BASE_URL}/api/drivers/{TEST_ID}",
                         json={"dutyType": "24h"}, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["dutyType"] == "24h"
        # /api/sync must carry dutyType so other devices keep the 24h rate
        s = client.get(f"{BASE_URL}/api/sync", timeout=20)
        assert s.status_code == 200
        d = next((x for x in s.json()["drivers"] if x["id"] == TEST_ID), None)
        assert d is not None, "driver missing from sync payload"
        assert d["dutyType"] == "24h", f"sync dropped dutyType: {d}"

    def test_delete_driver_cleanup(self, client):
        r = client.delete(f"{BASE_URL}/api/drivers/{TEST_ID}", timeout=15)
        assert r.status_code in (200, 204), r.text
        g = client.get(f"{BASE_URL}/api/drivers", timeout=15)
        d = next((x for x in g.json() if x["id"] == TEST_ID), None)
        assert d is None, "soft-deleted driver still returned by list"
