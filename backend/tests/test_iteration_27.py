"""
Iteration 27 — Super Admin Purge Deleted Records
Tests POST /api/admin/purge-deleted:
  * RBAC: super_admin OK / admin 403 / missing header 403
  * Semantics: hard-deletes only rows with deleted=true across every business collection
  * Idempotency: second call returns total=0
  * Non-deleted rows are preserved
"""
import os
import requests
import pytest

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://customer-trips.preview.emergentagent.com",
).rstrip("/")

PURGEABLE_COLLECTIONS = [
    "customers", "materials", "vehicles", "drivers", "trips", "payments",
    "expenses", "attendances", "quotes", "purchase_bills", "supervisor_ledger",
]


@pytest.fixture(scope="module")
def users():
    r = requests.get(f"{BASE_URL}/api/users", timeout=15)
    r.raise_for_status()
    all_users = r.json()
    sa = next(u for u in all_users if u["role"] == "super_admin" and u["phone"] == "9666888937")
    ravi = next(u for u in all_users if u["phone"] == "9666505054")
    return {"super": sa, "admin": ravi}


@pytest.fixture(scope="module")
def super_headers(users):
    return {"Content-Type": "application/json", "X-User-Id": users["super"]["id"]}


@pytest.fixture(scope="module")
def admin_headers(users):
    return {"Content-Type": "application/json", "X-User-Id": users["admin"]["id"]}


# ---------- 1. RBAC checks ----------

class TestPurgeRBAC:
    def test_purge_as_super_admin_returns_ok(self, super_headers):
        r = requests.post(f"{BASE_URL}/api/admin/purge-deleted", headers=super_headers, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert "total" in data and isinstance(data["total"], int)
        assert "byCollection" in data and isinstance(data["byCollection"], dict)
        # Every purgeable collection must be present in byCollection
        for coll in PURGEABLE_COLLECTIONS:
            assert coll in data["byCollection"], f"missing '{coll}' in byCollection"
            assert isinstance(data["byCollection"][coll], int)

    def test_purge_as_admin_returns_403(self, admin_headers):
        r = requests.post(f"{BASE_URL}/api/admin/purge-deleted", headers=admin_headers, timeout=15)
        assert r.status_code == 403, r.text
        detail = r.json().get("detail", "")
        assert "super admin" in detail.lower(), f"Unexpected detail: {detail!r}"

    def test_purge_without_x_user_id_returns_403(self):
        r = requests.post(
            f"{BASE_URL}/api/admin/purge-deleted",
            headers={"Content-Type": "application/json"},
            timeout=15,
        )
        assert r.status_code == 403, r.text
        detail = r.json().get("detail", "")
        assert "super admin" in detail.lower(), f"Unexpected detail: {detail!r}"


# ---------- 2. Idempotency ----------

class TestPurgeIdempotent:
    def test_second_call_returns_zero(self, super_headers):
        # First: ensure clean state
        r1 = requests.post(f"{BASE_URL}/api/admin/purge-deleted", headers=super_headers, timeout=30)
        assert r1.status_code == 200
        # Second call — nothing left to purge
        r2 = requests.post(f"{BASE_URL}/api/admin/purge-deleted", headers=super_headers, timeout=30)
        assert r2.status_code == 200
        data = r2.json()
        assert data["total"] == 0, f"Expected total=0 on second call, got {data['total']} -> {data['byCollection']}"
        for coll in PURGEABLE_COLLECTIONS:
            assert data["byCollection"][coll] == 0


# ---------- 3. End-to-end delete + purge semantics ----------

class TestPurgeEndToEnd:
    def test_created_then_deleted_trip_gets_purged(self, super_headers, users):
        # Need a customer & material to build a trip
        list_customers = requests.get(f"{BASE_URL}/api/customers", timeout=15).json()
        list_materials = requests.get(f"{BASE_URL}/api/materials", timeout=15).json()

        cust_id = None
        mat_id = None
        # Create a scratch customer + material as super_admin so purge cleanup
        # in later runs doesn't hit them (they'll live because we don't soft-delete them here).
        if not list_customers:
            r = requests.post(
                f"{BASE_URL}/api/customers",
                headers=super_headers,
                json={"name": "TEST_PurgeCustomer"},
                timeout=15,
            )
            assert r.status_code == 200, r.text
            cust_id = r.json()["id"]
        else:
            cust_id = list_customers[0]["id"]

        if not list_materials:
            r = requests.post(
                f"{BASE_URL}/api/materials",
                headers=super_headers,
                json={"name": "TEST_PurgeMat", "unit": "ton"},
                timeout=15,
            )
            assert r.status_code == 200, r.text
            mat_id = r.json()["id"]
        else:
            mat_id = list_materials[0]["id"]

        # 1. Create a trip (spec says "as Sandeep" — super admin id)
        trip_payload = {
            "customerId": cust_id,
            "materialId": mat_id,
            "date": "2026-01-15",
            "quantity": 1,
            "rate": 100,
            "amount": 100,
        }
        r = requests.post(
            f"{BASE_URL}/api/trips", headers=super_headers, json=trip_payload, timeout=15
        )
        assert r.status_code == 200, r.text
        trip_id = r.json()["id"]

        # 2. Confirm GET returns it
        listing = requests.get(f"{BASE_URL}/api/trips", timeout=15).json()
        assert any(t["id"] == trip_id for t in listing), "trip missing pre-delete"

        # 3. DELETE (soft delete)
        r = requests.delete(f"{BASE_URL}/api/trips/{trip_id}", headers=super_headers, timeout=15)
        assert r.status_code == 200

        # 4. Verify GET no longer includes it
        listing2 = requests.get(f"{BASE_URL}/api/trips", timeout=15).json()
        assert not any(t["id"] == trip_id for t in listing2), "trip still in list after soft delete"

        # 5. Purge
        r = requests.post(
            f"{BASE_URL}/api/admin/purge-deleted", headers=super_headers, timeout=30
        )
        assert r.status_code == 200
        purge = r.json()
        assert purge["byCollection"]["trips"] >= 1, (
            f"Expected trips purge count >= 1 (we soft-deleted one), got {purge['byCollection']}"
        )

        # 6. Verify tombstone gone — /api/sync with since=1970 should NOT return this id
        sync = requests.get(f"{BASE_URL}/api/sync", params={"since": "1970-01-01T00:00:00Z"}, timeout=30).json()
        assert not any(t["id"] == trip_id for t in sync.get("trips", [])), (
            "purged trip still returned by /api/sync"
        )


# ---------- 4. Non-deleted rows are preserved ----------

class TestPurgePreservesAlive:
    def test_alive_rows_unchanged(self, super_headers):
        # Count alive rows across a few collections before + after purge.
        # (purge already ran in TestPurgeIdempotent, so nothing to remove)
        before = {}
        for coll in ["trips", "payments", "expenses", "customers", "materials"]:
            rows = requests.get(f"{BASE_URL}/api/{coll}", timeout=15).json()
            before[coll] = len(rows)

        r = requests.post(f"{BASE_URL}/api/admin/purge-deleted", headers=super_headers, timeout=30)
        assert r.status_code == 200
        after = {}
        for coll in ["trips", "payments", "expenses", "customers", "materials"]:
            rows = requests.get(f"{BASE_URL}/api/{coll}", timeout=15).json()
            after[coll] = len(rows)

        assert before == after, f"Alive rows changed after purge: before={before} after={after}"
