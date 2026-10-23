"""Iteration 63 — Multi-photo POD on trips (client Jun 2026).

Covers:
  • Trip model accepts `podPhotos: Optional[List[str]]` (new field)
  • Legacy single `podPhoto` still works
  • Combination (podPhoto + podPhotos) is persisted and returned
  • Trip without any POD still saves (podPhotos is optional)
  • Update (PATCH/PUT) a trip's podPhotos list

Admin Ravi (9666505054 / 2288, adminId known) is used only as the
acting user header; a THROWAWAY adminId is used for the test trips so
nothing in the Ravi tenant is modified. All created trips are
hard-deleted at the end of each class.
"""
import os
import uuid
from typing import List

import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001"
).rstrip("/")
RAVI_USER_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"  # existing admin id

# A tiny 1×1 red JPEG as base64 data-URI (mimics the real client payload).
TINY_JPEG_B64 = (
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof"
    "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRw"
    "hMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wA"
    "ARCAABAAEDASIAAhEBAxEBAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EAL"
    "UQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNi"
)
PHOTO_1 = f"data:image/jpeg;base64,{TINY_JPEG_B64}"
PHOTO_2 = f"data:image/jpeg;base64,{TINY_JPEG_B64}XYZ"
PHOTO_3 = f"data:image/jpeg;base64,{TINY_JPEG_B64}ABC"


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({
        "Content-Type": "application/json",
        "X-User-Id": RAVI_USER_ID,
    })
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
        "quantity": 10,
        "rate": 100,
        "amount": 1000,
        "createdAt": "2026-01-15T10:00:00Z",
    }
    body.update(extra)
    return body


class TestTripPodPhotosCRUD:
    """POST /api/trips with podPhotos list; GET verifies persistence."""

    created_ids: List[str] = []
    admin_id = f"TEST_pod_{uuid.uuid4().hex[:12]}"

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

    def test_create_trip_with_pod_photos_list(self, api):
        body = _mk_trip(
            self.admin_id,
            podPhotos=[PHOTO_1, PHOTO_2, PHOTO_3],
            podPhoto=PHOTO_1,
        )
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert isinstance(data.get("podPhotos"), list), data
        assert len(data["podPhotos"]) == 3
        assert data["podPhotos"][0] == PHOTO_1
        assert data["podPhoto"] == PHOTO_1
        # GET verifies persistence
        got = self._get_trip(api, data["id"])
        assert len(got["podPhotos"]) == 3
        assert got["podPhoto"] == PHOTO_1

    def test_create_trip_with_only_pod_photos_no_legacy(self, api):
        body = _mk_trip(self.admin_id, podPhotos=[PHOTO_2, PHOTO_3])
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert len(data["podPhotos"]) == 2
        assert data["podPhotos"] == [PHOTO_2, PHOTO_3]
        # podPhoto is None/not set -> OK (optional)
        assert data.get("podPhoto") in (None, "")

    def test_create_trip_without_any_pod(self, api):
        body = _mk_trip(self.admin_id)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert data.get("podPhotos") in (None, [])
        assert data.get("podPhoto") in (None, "")

    def test_create_trip_with_legacy_single_pod_only(self, api):
        """Backwards compatibility: legacy clients only send podPhoto."""
        body = _mk_trip(self.admin_id, podPhoto=PHOTO_2)
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert data["podPhoto"] == PHOTO_2
        # podPhotos may be None or absent — frontend hydrates via tripPodPhotos()
        assert data.get("podPhotos") in (None, [])

    def test_update_trip_pod_photos_list(self, api):
        """PATCH /api/trips/{id} — change podPhotos array; GET verifies."""
        body = _mk_trip(self.admin_id, podPhotos=[PHOTO_1])
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        self.created_ids.append(tid)
        # Add a second POD photo via PATCH
        patch_body = {"podPhotos": [PHOTO_1, PHOTO_3], "podPhoto": PHOTO_1}
        r2 = api.patch(f"{BASE_URL}/api/trips/{tid}", json=patch_body, timeout=20)
        assert r2.status_code == 200, r2.text
        got = self._get_trip(api, tid)
        assert len(got["podPhotos"]) == 2
        assert got["podPhotos"] == [PHOTO_1, PHOTO_3]
        # Remove all POD photos (set to empty list)
        r3 = api.patch(
            f"{BASE_URL}/api/trips/{tid}",
            json={"podPhotos": [], "podPhoto": None},
            timeout=20,
        )
        assert r3.status_code == 200, r3.text
        got2 = self._get_trip(api, tid)
        assert got2.get("podPhotos") in (None, [])
        assert got2.get("podPhoto") in (None, "")

    def test_many_pod_photos_accepted(self, api):
        """Frontend caps at 10 — backend should accept the whole list."""
        many = [f"{PHOTO_1}#{i}" for i in range(10)]
        body = _mk_trip(self.admin_id, podPhotos=many, podPhoto=many[0])
        r = api.post(f"{BASE_URL}/api/trips", json=body, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        self.created_ids.append(data["id"])
        assert len(data["podPhotos"]) == 10
