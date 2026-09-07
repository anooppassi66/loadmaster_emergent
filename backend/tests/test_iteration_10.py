"""Iteration 10 backend tests.

Focus areas:
  * Soft-delete across all make_crud collections (customers, materials, vehicles,
    drivers, trips, payments, expenses, attendances).
  * DELETE /api/{collection}/{id} sets deleted:true, bumps updatedAt.
  * GET /api/{collection} hides soft-deleted rows.
  * GET /api/sync?since=<iso> STILL returns soft-deleted rows with deleted:true
    so peer devices can prune caches.
  * Regression sanity: business-settings GET/PATCH.
"""
from __future__ import annotations

import time
import pytest


# ---------- Small helpers ----------

def _payload_for(name: str) -> dict:
    today = "2026-01-15"
    payloads = {
        "customers": {"name": "TEST_Cust", "phone": "9000000001"},
        "materials": {"name": "TEST_Mat", "unit": "ton"},
        "vehicles": {"number": "TEST-9999", "label": "TEST_Truck"},
        "drivers": {"name": "TEST_Driver", "phone": "9000000002", "monthlySalary": 1000},
        # trips need customerId + materialId; we replace them in the fixture
        "trips": {
            "customerId": "PLACEHOLDER",
            "materialId": "PLACEHOLDER",
            "date": today,
            "quantity": 1,
            "rate": 100,
            "amount": 100,
            "status": "draft",
        },
        "payments": {
            "customerId": "PLACEHOLDER",
            "date": today,
            "amount": 500,
            "method": "Cash",
        },
        "expenses": {"date": today, "amount": 50, "category": "TEST"},
        "attendances": {
            "driverId": "PLACEHOLDER",
            "date": today,
            "status": "present",
        },
    }
    return payloads[name]


# ---------- Health ----------

def test_health(api_client, base_url):
    r = api_client.get(f"{base_url}/api/health")
    assert r.status_code == 200
    assert r.json().get("ok") is True


# ---------- Soft-delete across every make_crud collection ----------

@pytest.mark.parametrize(
    "name",
    ["customers", "materials", "vehicles", "drivers", "trips", "payments", "expenses", "attendances"],
)
def test_soft_delete_flow(api_client, base_url, name):
    """POST → GET (visible) → DELETE → GET (hidden) → /sync (still present with deleted:true)."""
    payload = _payload_for(name)

    # Trips/payments/attendances need real fk rows – create supporting rows on the fly.
    if name == "trips":
        c = api_client.post(f"{base_url}/api/customers", json={"name": "TEST_FK_Cust"}).json()
        m = api_client.post(f"{base_url}/api/materials", json={"name": "TEST_FK_Mat", "unit": "kg"}).json()
        payload["customerId"] = c["id"]
        payload["materialId"] = m["id"]
    if name == "payments":
        c = api_client.post(f"{base_url}/api/customers", json={"name": "TEST_FK_Cust_P"}).json()
        payload["customerId"] = c["id"]
    if name == "attendances":
        d = api_client.post(f"{base_url}/api/drivers", json={"name": "TEST_FK_Driver"}).json()
        payload["driverId"] = d["id"]

    # 1) Create
    r = api_client.post(f"{base_url}/api/{name}", json=payload)
    assert r.status_code == 200, f"{name} create failed: {r.status_code} {r.text}"
    created = r.json()
    oid = created["id"]

    # 2) List → present
    listed = api_client.get(f"{base_url}/api/{name}").json()
    assert any(row.get("id") == oid for row in listed), f"{name} not present after create"

    # 3) Delete – soft
    updated_before = created.get("updatedAt")
    time.sleep(0.05)  # ensure updatedAt strictly bumps
    r = api_client.delete(f"{base_url}/api/{name}/{oid}")
    assert r.status_code == 200
    assert r.json().get("ok") is True

    # 4) List → hidden
    listed_after = api_client.get(f"{base_url}/api/{name}").json()
    assert not any(row.get("id") == oid for row in listed_after), (
        f"{name} still visible in list after DELETE (soft-delete filter missing)"
    )

    # 5) Sync → still returned with deleted:true and bumped updatedAt
    sync = api_client.get(f"{base_url}/api/sync", params={"since": "2000-01-01T00:00:00Z"}).json()
    coll_rows = sync.get(name, [])
    tombstone = next((row for row in coll_rows if row.get("id") == oid), None)
    assert tombstone is not None, (
        f"{name} soft-deleted row missing from /sync response — peer devices cannot prune caches"
    )
    assert tombstone.get("deleted") is True, f"{name} tombstone missing deleted:true"
    assert (tombstone.get("updatedAt") or "") > (updated_before or ""), (
        f"{name} updatedAt was not bumped on soft-delete"
    )


# ---------- /sync since filter uses updatedAt > since ----------

def test_sync_since_filters_by_updatedAt(api_client, base_url):
    # Create a customer, capture timestamps
    r = api_client.post(f"{base_url}/api/customers", json={"name": "TEST_SinceFilter"})
    assert r.status_code == 200
    c = r.json()
    updated = c["updatedAt"]

    # since=now should NOT include the row (updatedAt not > now)
    sync = api_client.get(f"{base_url}/api/sync", params={"since": updated}).json()
    ids = [row["id"] for row in sync.get("customers", [])]
    assert c["id"] not in ids, "since filter should exclude rows updated <= since"

    # since=epoch should include the row
    sync2 = api_client.get(f"{base_url}/api/sync", params={"since": "2000-01-01T00:00:00Z"}).json()
    ids2 = [row["id"] for row in sync2.get("customers", [])]
    assert c["id"] in ids2, "since=epoch should include recently created row"

    # cleanup
    api_client.delete(f"{base_url}/api/customers/{c['id']}")


# ---------- Draft trip specifics (used by supervisor delete UX) ----------

def test_draft_trip_soft_delete_lifecycle(api_client, base_url):
    c = api_client.post(f"{base_url}/api/customers", json={"name": "TEST_Draft_Cust"}).json()
    m = api_client.post(f"{base_url}/api/materials", json={"name": "TEST_Draft_Mat", "unit": "ton"}).json()

    trip_payload = {
        "customerId": c["id"],
        "materialId": m["id"],
        "date": "2026-01-15",
        "quantity": 2,
        "rate": 100,
        "amount": 200,
        "status": "draft",
        "createdByUserId": "supervisor-test",
    }
    r = api_client.post(f"{base_url}/api/trips", json=trip_payload)
    assert r.status_code == 200
    trip = r.json()
    assert trip["status"] == "draft"

    # visible
    listed = api_client.get(f"{base_url}/api/trips").json()
    assert any(t["id"] == trip["id"] for t in listed)

    # delete
    assert api_client.delete(f"{base_url}/api/trips/{trip['id']}").status_code == 200

    # gone from list
    listed2 = api_client.get(f"{base_url}/api/trips").json()
    assert not any(t["id"] == trip["id"] for t in listed2)

    # present in sync with deleted:true
    sync = api_client.get(f"{base_url}/api/sync", params={"since": "2000-01-01T00:00:00Z"}).json()
    tomb = next((t for t in sync["trips"] if t["id"] == trip["id"]), None)
    assert tomb and tomb.get("deleted") is True


# ---------- Business settings regression ----------

def test_business_settings_get_patch(api_client, base_url):
    r = api_client.get(f"{base_url}/api/business-settings")
    assert r.status_code == 200
    body = r.json()
    assert "businessName" in body
    assert "tagline" in body
    original_name = body.get("businessName")
    original_tag = body.get("tagline")

    # PATCH
    new_name = "TEST_Business_Name"
    new_tag = "TEST_Tagline"
    r2 = api_client.patch(
        f"{base_url}/api/business-settings",
        json={"businessName": new_name, "tagline": new_tag},
    )
    assert r2.status_code == 200
    got = r2.json()
    assert got["businessName"] == new_name
    assert got["tagline"] == new_tag

    # Verify via GET
    r3 = api_client.get(f"{base_url}/api/business-settings").json()
    assert r3["businessName"] == new_name
    assert r3["tagline"] == new_tag

    # Restore
    api_client.patch(
        f"{base_url}/api/business-settings",
        json={"businessName": original_name or "GSM Suppliers", "tagline": original_tag or "Good Service & Materials"},
    )


# ---------- Bootstrap status ----------

def test_bootstrap_status(api_client, base_url):
    r = api_client.get(f"{base_url}/api/bootstrap")
    assert r.status_code == 200
    body = r.json()
    assert "hasUsers" in body
