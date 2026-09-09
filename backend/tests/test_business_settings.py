"""Tests for multi-tenant business-settings endpoints (iteration_15).

Verifies:
- GET returns singleton doc when adminId omitted
- GET seeds defaults for a new adminId
- PATCH upserts per-admin and persists
- Isolation between different adminIds
- next-quote / next-invoke atomic counters isolated per admin
- PDF footer string presence in frontend/src/pdf.ts (grep-based)
"""
import os
import re
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

ADMIN_A = "admin-a-test"
ADMIN_B = "admin-b-test"


@pytest.fixture(scope="module", autouse=True)
def cleanup_test_admins():
    """Ensure no leftover docs before & after this module."""
    m = MongoClient(MONGO_URL)
    coll = m[DB_NAME]["business_settings"]
    coll.delete_many({"_id": {"$in": [ADMIN_A, ADMIN_B]}})
    yield
    coll.delete_many({"_id": {"$in": [ADMIN_A, ADMIN_B]}})
    m.close()


@pytest.fixture
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ---------- Business settings: GET / PATCH per admin ----------

class TestBusinessSettingsScoping:

    def test_1_get_singleton_no_admin_id(self, api):
        r = api.get(f"{BASE_URL}/api/business-settings")
        assert r.status_code == 200, r.text
        data = r.json()
        assert "businessName" in data
        assert "quoteCounter" in data
        assert "invoiceCounter" in data
        assert "_id" not in data  # mongo _id must be stripped

    def test_2_get_seeds_defaults_for_admin_a(self, api):
        r = api.get(f"{BASE_URL}/api/business-settings", params={"adminId": ADMIN_A})
        assert r.status_code == 200, r.text
        data = r.json()
        # Fresh defaults
        assert data.get("businessName") == "GSM Suppliers"
        assert data.get("quoteCounter") == 0
        assert data.get("invoiceCounter") == 0
        assert "_id" not in data

    def test_3_patch_admin_a_updates_doc(self, api):
        r = api.patch(
            f"{BASE_URL}/api/business-settings",
            params={"adminId": ADMIN_A},
            json={"businessName": "Alpha Traders", "phone": "9111111111"},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("businessName") == "Alpha Traders"
        assert data.get("phone") == "9111111111"

    def test_4_admin_b_isolated_from_admin_a(self, api):
        r = api.get(f"{BASE_URL}/api/business-settings", params={"adminId": ADMIN_B})
        assert r.status_code == 200, r.text
        data = r.json()
        # Should be seeded defaults, NOT Alpha Traders
        assert data.get("businessName") == "GSM Suppliers"
        assert data.get("phone") == "9666888937"  # default
        assert data.get("quoteCounter") == 0
        assert data.get("invoiceCounter") == 0

    def test_5_admin_a_persists_after_patch(self, api):
        r = api.get(f"{BASE_URL}/api/business-settings", params={"adminId": ADMIN_A})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("businessName") == "Alpha Traders"
        assert data.get("phone") == "9111111111"


# ---------- Counter isolation ----------

class TestCounterIsolation:

    def test_6_next_quote_admin_a_increments(self, api):
        r1 = api.post(f"{BASE_URL}/api/business-settings/next-quote", params={"adminId": ADMIN_A})
        assert r1.status_code == 200, r1.text
        v1 = r1.json().get("quoteCounter")
        r2 = api.post(f"{BASE_URL}/api/business-settings/next-quote", params={"adminId": ADMIN_A})
        assert r2.status_code == 200, r2.text
        v2 = r2.json().get("quoteCounter")
        assert v1 == 1, f"expected 1, got {v1}"
        assert v2 == 2, f"expected 2, got {v2}"

    def test_7_next_quote_admin_b_isolated(self, api):
        r = api.post(f"{BASE_URL}/api/business-settings/next-quote", params={"adminId": ADMIN_B})
        assert r.status_code == 200, r.text
        assert r.json().get("quoteCounter") == 1

    def test_8_next_invoice_admin_a_increments(self, api):
        r1 = api.post(f"{BASE_URL}/api/business-settings/next-invoice", params={"adminId": ADMIN_A})
        assert r1.status_code == 200, r1.text
        v1 = r1.json().get("invoiceCounter")
        r2 = api.post(f"{BASE_URL}/api/business-settings/next-invoice", params={"adminId": ADMIN_A})
        assert r2.status_code == 200, r2.text
        v2 = r2.json().get("invoiceCounter")
        assert v1 == 1, f"expected 1, got {v1}"
        assert v2 == 2, f"expected 2, got {v2}"

    def test_9_next_invoice_admin_b_isolated(self, api):
        r = api.post(f"{BASE_URL}/api/business-settings/next-invoice", params={"adminId": ADMIN_B})
        assert r.status_code == 200, r.text
        assert r.json().get("invoiceCounter") == 1


# ---------- PDF footer string ----------

class TestPdfFooter:

    def test_10_pdf_footer_string_four_occurrences(self):
        path = "/app/frontend/src/pdf.ts"
        assert os.path.exists(path), f"missing {path}"
        with open(path, "r", encoding="utf-8") as f:
            content = f.read()
        matches = re.findall(r"PDF generated by GSM Suppliers", content)
        assert len(matches) == 4, (
            f"expected 4 occurrences of footer string, found {len(matches)}"
        )
