"""Iteration 64 — Multi-pick + Photo Labels + End Trip POD (Jan 2026).

Covers the backend side of the three features requested by the Telugu
customer:
  1. Multi photo gallery pick — delivered as a `podPhotos: List[str]`.
  2. End Trip Photos — PATCH /api/trips/{id} must accept
     `podPhotos` + `podPhotoLabels` + `podPhoto` together.
  3. Photo Labels — `podPhotoLabels: Optional[List[str]]` persists
     Front / Back / Other per POD item.

A THROWAWAY adminId is used so Ravi's tenant isn't touched. All
created trips are hard-deleted in teardown.
"""
import os
import uuid
from typing import List

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://customer-trips.preview.emergentagent.com").rstrip("/")
RAVI_USER_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"

TINY = "data:image/jpeg;base64,/9j/AAA"
P1, P2, P3 = f"{TINY}#1", f"{TINY}#2", f"{TINY}#3"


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
        "customerName": "TEST_Customer_i64",
        "materialId": str(uuid.uuid4()),
        "materialName": "TEST_Material_i64",
        "date": "2026-01-15",
        "quantity": 10,
        "rate": 100,
        "amount": 1000,
        "createdAt": "2026-01-15T10:00:00Z",
    }
    body.update(extra)
    return body


class TestPodLabelsAddTrip:
    """POST /api/trips with podPhotos + podPhotoLabels (Add Trip path)."""

    created_ids: List[str] = []
    admin_id = f"TEST_i64_{uuid.uuid4().hex[:12]}"

    @classmethod
    def teardown_class(cls):
        s = requests.Session()
        s.headers.update({"X-User-Id": RAVI_USER_ID})
        for tid in cls.created_ids:
            try:
                s.delete(f"{BASE_URL}/api/trips/{tid}", timeout=10)
            except Exception:
                pass

    def _get_trip(self, api, tid: str) -> dict:
        r = api.get(f"{BASE_URL}/api/trips", timeout=15)
        assert r.status_code == 200, r.text
        for row in r.json():
            if row.get("id") == tid:
                return row
        pytest.fail(f"Trip {tid} not found in list response")

    def test_create_with_three_photos_and_labels(self, api):
        body = _mk_trip(
            self.admin_id,
            podPhotos=[P1, P2, P3],
            podPhotoLabels=["Front", "Back", "Other"],
            podPhoto=P1,
        )
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert data["podPhotos"] == [P1, P2, P3]
        assert data["podPhotoLabels"] == ["Front", "Back", "Other"]
        assert data["podPhoto"] == P1
        got = self._get_trip(api, data["id"])
        assert got["podPhotos"] == [P1, P2, P3]
        assert got["podPhotoLabels"] == ["Front", "Back", "Other"]
        assert got["podPhoto"] == P1

    def test_cycle_label_persists_on_patch(self, api):
        """Tapping the tag cycles Other → Front; PATCH must persist."""
        body = _mk_trip(
            self.admin_id,
            podPhotos=[P1, P2, P3],
            podPhotoLabels=["Front", "Back", "Other"],
            podPhoto=P1,
        )
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        self.created_ids.append(tid)
        patch = {
            "podPhotos": [P1, P2, P3],
            "podPhotoLabels": ["Front", "Back", "Front"],  # Other -> Front
            "podPhoto": P1,
        }
        r2 = api.patch(f"{BASE_URL}/api/trips/{tid}", json=patch, timeout=20)
        assert r2.status_code == 200, r2.text
        got = self._get_trip(api, tid)
        assert got["podPhotoLabels"] == ["Front", "Back", "Front"]

    def test_legacy_single_pod_without_labels(self, api):
        """Backwards compat — legacy clients only send podPhoto; labels None."""
        body = _mk_trip(self.admin_id, podPhoto=P2)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert data["podPhoto"] == P2
        assert data.get("podPhotoLabels") in (None, [])


class TestPodLabelsEndTrip:
    """PATCH /api/trips/{id} simulating the End Trip sheet save."""

    created_ids: List[str] = []
    admin_id = f"TEST_i64et_{uuid.uuid4().hex[:12]}"

    @classmethod
    def teardown_class(cls):
        s = requests.Session()
        s.headers.update({"X-User-Id": RAVI_USER_ID})
        for tid in cls.created_ids:
            try:
                s.delete(f"{BASE_URL}/api/trips/{tid}", timeout=10)
            except Exception:
                pass

    def test_end_trip_patch_pod_photos_and_labels(self, api):
        # 1. Create a loading trip without POD photos.
        body = _mk_trip(self.admin_id, status="loading")
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200
        tid = r.json()["id"]
        self.created_ids.append(tid)
        # 2. End Trip saves 2 POD photos with labels Front + Back.
        patch = {
            "deliveryLat": 17.4,
            "deliveryLng": 78.4,
            "deliveryAddress": "TEST_Site",
            "podPhotos": [P1, P2],
            "podPhotoLabels": ["Front", "Back"],
            "podPhoto": P1,
            "unloadingDate": "2026-01-15",
            "status": "completed",
            "completedAt": "2026-01-15T18:30:00Z",
        }
        r2 = api.patch(f"{BASE_URL}/api/trips/{tid}", json=patch, timeout=20)
        assert r2.status_code == 200, r2.text
        # 3. Verify via GET.
        g = api.get(f"{BASE_URL}/api/trips", timeout=15)
        row = next((x for x in g.json() if x.get("id") == tid), None)
        assert row is not None
        assert row["podPhotos"] == [P1, P2]
        assert row["podPhotoLabels"] == ["Front", "Back"]
        assert row["podPhoto"] == P1
        assert row["status"] == "completed"
        assert row.get("deliveryAddress") == "TEST_Site"

    def test_end_trip_clear_pod(self, api):
        body = _mk_trip(
            self.admin_id,
            podPhotos=[P1, P2],
            podPhotoLabels=["Front", "Back"],
            podPhoto=P1,
        )
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200
        tid = r.json()["id"]
        self.created_ids.append(tid)
        patch = {"podPhotos": [], "podPhotoLabels": [], "podPhoto": None}
        r2 = api.patch(f"{BASE_URL}/api/trips/{tid}", json=patch, timeout=20)
        assert r2.status_code == 200
        g = api.get(f"{BASE_URL}/api/trips", timeout=15)
        row = next((x for x in g.json() if x.get("id") == tid), None)
        assert row.get("podPhotos") in (None, [])
        assert row.get("podPhotoLabels") in (None, [])
        assert row.get("podPhoto") in (None, "")
