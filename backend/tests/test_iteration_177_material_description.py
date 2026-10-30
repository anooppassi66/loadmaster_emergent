# Iteration 177: Material description persistence + quote item description + /billing popup-free endpoints
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE_URL}/api"

RAVI_PHONE, RAVI_PIN = "9666505054", "2288"


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": RAVI_PHONE, "pin": RAVI_PIN}, timeout=20)
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip(f"Ravi signin failed: {r.status_code} {r.text[:200]}")
    u = r.json()
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {u['sessionToken']}", "Content-Type": "application/json"})
    s.headers["X-User-Id"] = u["id"]
    s.admin_id = u.get("adminId") or u.get("id")
    return s


@pytest.fixture(scope="module")
def created(ravi):
    ids = {"materials": [], "quotes": []}
    yield ids
    for ent, lst in ids.items():
        for i in lst:
            ravi.delete(f"{API}/{ent}/{i}", timeout=20)


# Materials: description create/list/patch/clear
class TestMaterialDescription:
    def test_create_with_description(self, ravi, created):
        mid = "TEST_mat_" + uuid.uuid4().hex[:8]
        r = ravi.post(f"{API}/materials", json={"id": mid, "name": "TEST_Blue Metal 20mm", "hsn": "2517",
                                                "description": "20mm Blue Metal - Washed", "adminId": ravi.admin_id}, timeout=20)
        assert r.status_code == 200, r.text
        created["materials"].append(mid)
        assert r.json()["description"] == "20mm Blue Metal - Washed"
        lst = ravi.get(f"{API}/materials", timeout=20).json()
        row = next((m for m in lst if m["id"] == mid), None)
        assert row and row["description"] == "20mm Blue Metal - Washed" and row["hsn"] == "2517"
        assert "_id" not in row

    def test_create_without_description(self, ravi, created):
        mid = "TEST_mat_" + uuid.uuid4().hex[:8]
        r = ravi.post(f"{API}/materials", json={"id": mid, "name": "TEST_Sand", "adminId": ravi.admin_id}, timeout=20)
        assert r.status_code == 200, r.text
        created["materials"].append(mid)
        assert r.json().get("description") is None

    def test_patch_description_and_clear(self, ravi, created):
        mid = created["materials"][0]
        r = ravi.patch(f"{API}/materials/{mid}", json={"name": "TEST_Blue Metal 20mm", "hsn": "2517",
                                                       "description": "Edited desc"}, timeout=20)
        assert r.status_code == 200, r.text
        row = next(m for m in ravi.get(f"{API}/materials", timeout=20).json() if m["id"] == mid)
        assert row["description"] == "Edited desc"
        r = ravi.patch(f"{API}/materials/{mid}", json={"description": None}, timeout=20)
        assert r.status_code == 200, r.text
        row = next(m for m in ravi.get(f"{API}/materials", timeout=20).json() if m["id"] == mid)
        assert not row.get("description")

    def test_sync_includes_description(self, ravi, created):
        mid = created["materials"][0]
        ravi.patch(f"{API}/materials/{mid}", json={"description": "Sync desc"}, timeout=20)
        r = ravi.get(f"{API}/sync", timeout=30)
        assert r.status_code == 200, r.text
        mats = r.json().get("materials", [])
        row = next((m for m in mats if m["id"] == mid), None)
        assert row and row.get("description") == "Sync desc"


# Quotes: line item description persists
class TestQuoteItemDescription:
    def test_quote_item_description_roundtrip(self, ravi, created):
        qid = "TEST_q_" + uuid.uuid4().hex[:8]
        body = {"id": qid, "adminId": ravi.admin_id, "number": "TEST-QT-" + qid[-6:], "documentType": "quote",
                "date": "2026-01-15", "billToName": "TEST_Customer",
                "items": [{"name": "TEST_Blue Metal 20mm", "description": "20mm Blue Metal - Washed", "hsn": "2517",
                           "qty": 2, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}],
                "subTotal": 200, "cgstAmount": 5, "sgstAmount": 5, "total": 210}
        r = ravi.post(f"{API}/quotes", json=body, timeout=20)
        assert r.status_code == 200, r.text
        created["quotes"].append(qid)
        row = next(q for q in ravi.get(f"{API}/quotes", timeout=20).json() if q["id"] == qid)
        assert row["items"][0]["description"] == "20mm Blue Metal - Washed"
        items = row["items"]
        items[0]["description"] = "Edited line desc"
        r = ravi.patch(f"{API}/quotes/{qid}", json={"items": items}, timeout=20)
        assert r.status_code == 200, r.text
        row = next(q for q in ravi.get(f"{API}/quotes", timeout=20).json() if q["id"] == qid)
        assert row["items"][0]["description"] == "Edited line desc"


# Billing endpoints still reachable (frontend now drives its own popup)
class TestBillingSmoke:
    def test_billing_config(self, ravi):
        r = ravi.get(f"{API}/billing/config", timeout=20)
        assert r.status_code == 200, r.text
        assert "enabled" in r.json()

    def test_upgrade_quote(self, ravi):
        r = ravi.get(f"{API}/billing/upgrade-quote", timeout=20)
        assert r.status_code == 200, r.text
        assert "eligible" in r.json()
