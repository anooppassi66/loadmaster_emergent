# Iteration 209 — Non-GST statement: POD photos only (no billPhoto fallback)
# Covers: GET /api/public/bill/{trip_id}?k=<createdAt> POD-only behaviour.
# Run with SEED_ONLY=1 to keep the seeded data (customer/trips) for UI testing;
# ids are written to /tmp/iter209_seed.json. Run with CLEANUP_ONLY=1 to delete.
import base64
import json
import os
import struct
import zlib

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
SEED_FILE = "/tmp/iter209_seed.json"
MATERIAL_ID = "mvrmgm2n-o9jgr9q"  # Task's "Robo Sand"


def _png(r, g, b, size=40):
    raw = b"".join(b"\x00" + bytes([r, g, b]) * size for _ in range(size))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) \
        + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode()


BILL_IMG = _png(220, 30, 30)    # red = purchase bill photo (must never show)
POD_IMG = _png(30, 180, 60)     # green = POD Front photo
ROYALTY_IMG = _png(30, 30, 220)  # blue = royalty


def login():
    r = requests.post(f"{BASE_URL}/api/signin",
                      json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}


def seed(h):
    c = requests.post(f"{BASE_URL}/api/customers", headers=h, json={
        "adminId": "mvrlsc83-iyunfoj", "name": "TEST_PODCust", "phone": "9000099209", "customerType": "non_gst", "gstin": ""})
    assert c.status_code == 200, c.text
    cid = c.json()["id"]
    base = {"adminId": "mvrlsc83-iyunfoj", "customerId": cid, "customerName": "TEST_PODCust", "materialId": MATERIAL_ID,
            "materialName": "Robo Sand", "quantity": 10, "rate": 500, "amount": 5000,
            "billType": "non_gst", "status": "published"}
    a = requests.post(f"{BASE_URL}/api/trips", headers=h, json={
        **base, "date": "2026-01-05T00:00:00.000Z", "siteLandmark": "TEST_SiteA",
        "billPhoto": BILL_IMG, "royaltyPhoto": ROYALTY_IMG, "purchasePhotos": [BILL_IMG, ROYALTY_IMG]})
    assert a.status_code == 200, a.text
    b = requests.post(f"{BASE_URL}/api/trips", headers=h, json={
        **base, "date": "2026-01-06T00:00:00.000Z", "siteLandmark": "TEST_SiteB",
        "billPhoto": BILL_IMG, "royaltyPhoto": ROYALTY_IMG, "purchasePhotos": [BILL_IMG, ROYALTY_IMG],
        "podPhotos": [POD_IMG], "podPhotoLabels": ["Front"], "podPhoto": POD_IMG})
    assert b.status_code == 200, b.text
    data = {"customerId": cid, "tripA": a.json(), "tripB": b.json()}
    with open(SEED_FILE, "w") as f:
        json.dump({"customerId": cid, "tripA": {"id": a.json()["id"], "createdAt": a.json()["createdAt"]},
                   "tripB": {"id": b.json()["id"], "createdAt": b.json()["createdAt"]}}, f)
    return data


def cleanup(h, cid, trip_ids):
    for t in trip_ids:
        requests.delete(f"{BASE_URL}/api/trips/{t}", headers=h)
    requests.delete(f"{BASE_URL}/api/customers/{cid}", headers=h)


@pytest.fixture(scope="module")
def seeded():
    h = login()
    d = seed(h)
    yield h, d
    if os.environ.get("SEED_ONLY") != "1":
        cleanup(h, d["customerId"], [d["tripA"]["id"], d["tripB"]["id"]])


class TestPublicBillPodOnly:
    def test_trip_a_bill_only_shows_not_available(self, seeded):
        _, d = seeded
        t = d["tripA"]
        r = requests.get(f"{BASE_URL}/api/public/bill/{t['id']}", params={"k": t["createdAt"]})
        assert r.status_code == 200
        assert "POD photo not available" in r.text
        assert BILL_IMG not in r.text and ROYALTY_IMG not in r.text
        assert "<img" not in r.text

    def test_trip_b_shows_pod_image(self, seeded):
        _, d = seeded
        t = d["tripB"]
        r = requests.get(f"{BASE_URL}/api/public/bill/{t['id']}", params={"k": t["createdAt"]})
        assert r.status_code == 200
        assert POD_IMG in r.text
        assert BILL_IMG not in r.text
        assert "POD photo not available" not in r.text

    def test_wrong_key_hides_pod(self, seeded):
        _, d = seeded
        r = requests.get(f"{BASE_URL}/api/public/bill/{d['tripB']['id']}", params={"k": "wrong"})
        assert r.status_code == 200
        assert "POD photo not available" in r.text and POD_IMG not in r.text

    def test_missing_key_hides_pod(self, seeded):
        _, d = seeded
        r = requests.get(f"{BASE_URL}/api/public/bill/{d['tripB']['id']}")
        assert "POD photo not available" in r.text

    def test_unknown_trip(self):
        r = requests.get(f"{BASE_URL}/api/public/bill/does-not-exist", params={"k": "x"})
        assert r.status_code == 200 and "POD photo not available" in r.text

    def test_pod_back_only_falls_to_first_pod_not_bill(self, seeded):
        h, d = seeded
        t = d["tripB"]
        # Labels without Front -> first POD photo, never billPhoto
        u = requests.patch(f"{BASE_URL}/api/trips/{t['id']}", headers=h,
                         json={"podPhotoLabels": ["Back"]})
        assert u.status_code == 200, u.text
        r = requests.get(f"{BASE_URL}/api/public/bill/{t['id']}", params={"k": t["createdAt"]})
        assert POD_IMG in r.text and BILL_IMG not in r.text
        # restore
        requests.patch(f"{BASE_URL}/api/trips/{t['id']}", headers=h,
                     json={"podPhotoLabels": ["Front"]})


if __name__ == "__main__":
    hh = login()
    if os.environ.get("CLEANUP_ONLY") == "1":
        s = json.load(open(SEED_FILE))
        cleanup(hh, s["customerId"], [s["tripA"]["id"], s["tripB"]["id"]])
        print("cleaned", s)
    else:
        dd = seed(hh)
        print(json.load(open(SEED_FILE)))
