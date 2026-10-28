# Iteration 139: Trip.purchasePhotos (multi purchase photos) persist on create/patch; legacy billPhoto/royaltyPhoto kept
import os
import pytest
import requests


def _base():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL")
    if not url:
        txt = open("/app/frontend/.env").read()
        url = txt.split("EXPO_PUBLIC_BACKEND_URL=")[1].split()[0].strip().strip('"')
    return url.rstrip("/")


BASE = _base()
CREATED = {"customers": [], "trips": []}
ADM = {}
IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIy"


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"signin failed {r.status_code}")
    j = r.json()
    ADM["id"] = j["id"]
    h = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}", "X-User-Id": j["id"], "Content-Type": "application/json"}
    yield h
    for t in CREATED["trips"]:
        requests.delete(f"{BASE}/api/trips/{t}", headers=h)
    for c in CREATED["customers"]:
        requests.delete(f"{BASE}/api/customers/{c}", headers=h)


@pytest.fixture(scope="module")
def ctx(H):
    mats = requests.get(f"{BASE}/api/materials", headers=H).json()
    c = requests.post(f"{BASE}/api/customers", headers=H, json={"adminId": ADM["id"], "name": "TEST_i139_Cust", "gstin": ""}).json()
    CREATED["customers"].append(c["id"])
    return {"mat": mats[0]["id"], "c": c["id"]}


def _get(H, tid):
    for t in requests.get(f"{BASE}/api/trips", headers=H).json():
        if t.get("id") == tid:
            return t
    return None


def _create(H, ctx, **extra):
    body = {"adminId": ADM["id"], "customerId": ctx["c"], "materialId": ctx["mat"], "date": "2026-01-15T12:00:00.000Z",
            "dcNo": "", "quantity": 1, "rate": 100, "amount": 100, "status": "new", "notes": "TEST_i139"}
    body.update(extra)
    r = requests.post(f"{BASE}/api/trips", headers=H, json=body)
    assert r.status_code in (200, 201), r.text
    CREATED["trips"].append(r.json()["id"])
    return r.json()


class TestPurchasePhotos:
    # create with 3 purchase photos -> persisted list + mirrors
    def test_create_persists(self, H, ctx):
        ph = [IMG + "A", IMG + "B", IMG + "C"]
        t = _create(H, ctx, purchasePhotos=ph, billPhoto=ph[0], royaltyPhoto=ph[1])
        g = _get(H, t["id"])
        assert g["purchasePhotos"] == ph
        assert g["billPhoto"] == ph[0] and g["royaltyPhoto"] == ph[1]

    # patch reduces list (delete one)
    def test_patch_updates(self, H, ctx):
        ph = [IMG + "A", IMG + "B", IMG + "C"]
        t = _create(H, ctx, purchasePhotos=ph)
        r = requests.patch(f"{BASE}/api/trips/{t['id']}", headers=H, json={"purchasePhotos": [ph[0], ph[2]], "billPhoto": ph[0], "royaltyPhoto": ph[2]})
        assert r.status_code == 200, r.text
        g = _get(H, t["id"])
        assert g["purchasePhotos"] == [ph[0], ph[2]] and g["royaltyPhoto"] == ph[2]

    # legacy trip (only bill/royalty) still OK; purchasePhotos absent/None
    def test_legacy(self, H, ctx):
        t = _create(H, ctx, billPhoto=IMG + "L1", royaltyPhoto=IMG + "L2")
        g = _get(H, t["id"])
        assert g["billPhoto"] == IMG + "L1" and not g.get("purchasePhotos")

    # >10 photos accepted by backend (UI caps at 10)
    def test_many(self, H, ctx):
        ph = [IMG + str(i) for i in range(12)]
        t = _create(H, ctx, purchasePhotos=ph)
        assert len(_get(H, t["id"])["purchasePhotos"]) == 12
