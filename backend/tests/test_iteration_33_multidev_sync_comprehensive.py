"""Iteration 33 — Comprehensive multi-device sync verification.

Backend-only per review request. Verifies that every mutation type
(Add / Edit / Delete / Approve draft->published / Payment CRUD /
Supervisor wallet advance+settlement / Cross-entity multi-op) is
correctly surfaced through /api/sync so the frontend sync bus can
fan the change out to every subscribed screen within its 5s poll.

6 scenarios from the review request:
  1) Approval sync   — draft trip -> patch to published (amount/rate/qty)
  2) Supervisor wallet — POST advance, POST settlement, delta pull
  3) Payment sync    — POST + PATCH + DELETE (tombstone)
  4) Customer edit   — PATCH followUp:true
  5) Cross-entity    — expense + driver + vehicle in quick succession,
                       then PATCH each, DELETE each
  6) Idempotency     — double POST /api/trips and /api/payments with
                       same client-supplied id => only one row exists

Cleanup:
  All TEST_i33 rows are soft-deleted in module teardown.
"""

import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")

# Prefer localhost for speed; fall back to public URL if localhost unreachable
LOCAL = "http://localhost:8001"
PUBLIC = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or LOCAL
).rstrip("/")
try:
    requests.get(f"{LOCAL}/api/health", timeout=2).raise_for_status()
    BASE_URL = LOCAL
except Exception:
    BASE_URL = PUBLIC
API = f"{BASE_URL}/api"


# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def http():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def seed(http):
    """Per-module seed: customer + material + supervisor uid (fake but stable).
    All ids prefixed TEST_i33 for easy identification / cleanup."""
    tag = uuid.uuid4().hex[:8]
    cust = {"id": f"TEST_i33-cust-{tag}", "name": "TEST_i33 Customer"}
    r = http.post(f"{API}/customers", json=cust)
    assert r.status_code == 200, r.text
    mat = {"id": f"TEST_i33-mat-{tag}", "name": "TEST_i33 Material", "unit": "ton"}
    r = http.post(f"{API}/materials", json=mat)
    assert r.status_code == 200, r.text

    state = {
        "tag": tag,
        "customerId": cust["id"],
        "materialId": mat["id"],
        "adminId": f"TEST_i33-admin-{tag}",
        "supervisorId": f"TEST_i33-sup-{tag}",
        "trip_ids": [],
        "payment_ids": [],
        "ledger_ids": [],
        "expense_ids": [],
        "driver_ids": [],
        "vehicle_ids": [],
        "customer_ids": [cust["id"]],
        "material_ids": [mat["id"]],
    }
    yield state

    # Cleanup — soft-delete every row we created
    def _wipe(coll, ids):
        for i in ids:
            try:
                http.delete(f"{API}/{coll}/{i}")
            except Exception:
                pass

    _wipe("trips", state["trip_ids"])
    _wipe("payments", state["payment_ids"])
    _wipe("supervisor_ledger", state["ledger_ids"])
    _wipe("expenses", state["expense_ids"])
    _wipe("drivers", state["driver_ids"])
    _wipe("vehicles", state["vehicle_ids"])
    _wipe("customers", state["customer_ids"])
    _wipe("materials", state["material_ids"])


def _now_baseline_iso():
    """Return an ISO ts safely 1.1s in the past, then sleep so any
    subsequent updatedAt is guaranteed strictly greater."""
    ts = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
    time.sleep(1.1)
    return ts


def _find(rows, rid):
    return next((r for r in rows if r["id"] == rid), None)


# ---------- 1) Approval sync: draft -> published ----------

class TestApprovalSync:
    def test_draft_to_published_propagates_via_sync(self, http, seed):
        baseline = _now_baseline_iso()
        # Create draft trip (supervisor path)
        draft = {
            "id": f"TEST_i33-trip-approve-{seed['tag']}",
            "adminId": seed["adminId"],
            "customerId": seed["customerId"],
            "materialId": seed["materialId"],
            "date": "2026-01-15",
            "status": "draft",
            "dcNo": "i33-APP",
        }
        r = http.post(f"{API}/trips", json=draft)
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        seed["trip_ids"].append(tid)
        assert r.json()["status"] == "draft"
        before_ts = r.json()["updatedAt"]

        # give updatedAt some space so the patch is strictly newer
        time.sleep(1.1)

        # Admin approves: patch status=published + amount/rate/quantity
        approve_body = {
            "status": "published",
            "amount": 5000,
            "rate": 500,
            "quantity": 10,
            "approvedByUserId": seed["adminId"],
            "approvedAt": datetime.now(timezone.utc).isoformat(),
        }
        r = http.patch(f"{API}/trips/{tid}", json=approve_body)
        assert r.status_code == 200, r.text
        approved = r.json()
        assert approved["status"] == "published"
        assert approved["amount"] == 5000
        assert approved["rate"] == 500
        assert approved["quantity"] == 10
        assert approved["updatedAt"] > before_ts

        # Device B doing a delta pull since baseline must see the flipped row
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        row = _find(r.json()["trips"], tid)
        assert row is not None, "delta /api/sync missing the approved trip"
        assert row["status"] == "published"
        assert row["amount"] == 5000
        assert row["updatedAt"] == approved["updatedAt"]


# ---------- 2) Supervisor wallet: advance + settlement ----------

class TestSupervisorWalletSync:
    def test_advance_then_settlement_visible_in_sync(self, http, seed):
        baseline = _now_baseline_iso()
        adv = {
            "id": f"TEST_i33-adv-{seed['tag']}",
            "adminId": seed["adminId"],
            "supervisorId": seed["supervisorId"],
            "type": "advance",
            "amount": 5000,
            "date": "2026-01-15",
            "note": "TEST_i33 advance",
        }
        r = http.post(f"{API}/supervisor_ledger", json=adv)
        assert r.status_code == 200, r.text
        adv_id = r.json()["id"]
        seed["ledger_ids"].append(adv_id)
        assert r.json()["type"] == "advance"
        assert r.json()["amount"] == 5000

        # Full sync must include the row
        r = http.get(f"{API}/sync")
        assert r.status_code == 200
        assert "supervisor_ledger" in r.json()
        row = _find(r.json()["supervisor_ledger"], adv_id)
        assert row is not None, "advance missing from full /api/sync"
        assert row["type"] == "advance"

        time.sleep(1.1)

        # Second entry — settlement
        settle = {
            "id": f"TEST_i33-settle-{seed['tag']}",
            "adminId": seed["adminId"],
            "supervisorId": seed["supervisorId"],
            "type": "settlement",
            "amount": 2000,
            "date": "2026-01-15",
            "note": "TEST_i33 settlement",
        }
        r = http.post(f"{API}/supervisor_ledger", json=settle)
        assert r.status_code == 200, r.text
        set_id = r.json()["id"]
        seed["ledger_ids"].append(set_id)

        # Delta sync since baseline must include BOTH
        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        ids_in_delta = {row["id"] for row in r.json()["supervisor_ledger"]}
        assert adv_id in ids_in_delta, "advance missing in delta"
        assert set_id in ids_in_delta, "settlement missing in delta"


# ---------- 3) Payment sync: POST + PATCH + DELETE (tombstone) ----------

class TestPaymentSync:
    def test_payment_crud_propagates(self, http, seed):
        baseline = _now_baseline_iso()
        pay = {
            "id": f"TEST_i33-pay-{seed['tag']}",
            "adminId": seed["adminId"],
            "customerId": seed["customerId"],
            "date": "2026-01-15",
            "amount": 1000,
            "method": "Cash",
            "note": "TEST_i33 initial",
        }
        r = http.post(f"{API}/payments", json=pay)
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        seed["payment_ids"].append(pid)
        assert r.json()["amount"] == 1000

        # Show up in delta sync
        r = http.get(f"{API}/sync", params={"since": baseline})
        row = _find(r.json()["payments"], pid)
        assert row is not None and row["amount"] == 1000

        time.sleep(1.1)

        # PATCH the payment (edit amount)
        r = http.patch(f"{API}/payments/{pid}", json={"amount": 2500, "note": "TEST_i33 edited"})
        assert r.status_code == 200, r.text
        assert r.json()["amount"] == 2500
        patched_ts = r.json()["updatedAt"]

        # Delta pull sees the updated amount
        r = http.get(f"{API}/sync", params={"since": baseline})
        row = _find(r.json()["payments"], pid)
        assert row is not None
        assert row["amount"] == 2500
        assert row["updatedAt"] == patched_ts

        time.sleep(1.1)

        # DELETE — should soft-delete and produce a tombstone
        r = http.delete(f"{API}/payments/{pid}")
        assert r.status_code == 200, r.text
        assert r.json() == {"ok": True}

        # /api/payments (live) should not include it
        r = http.get(f"{API}/payments")
        assert pid not in [p["id"] for p in r.json()]

        # /api/sync delta must surface tombstone (deleted:true, same id)
        r = http.get(f"{API}/sync", params={"since": baseline})
        row = _find(r.json()["payments"], pid)
        assert row is not None, "tombstone missing from /api/sync"
        assert row.get("deleted") is True
        assert row["id"] == pid


# ---------- 4) Customer edit sync: followUp:true ----------

class TestCustomerEditSync:
    def test_patch_followup_true_visible_in_sync(self, http, seed):
        # Fresh customer for isolation
        cust = {
            "id": f"TEST_i33-cust-fu-{seed['tag']}",
            "adminId": seed["adminId"],
            "name": "TEST_i33 FollowUp Customer",
        }
        r = http.post(f"{API}/customers", json=cust)
        assert r.status_code == 200, r.text
        cid = r.json()["id"]
        seed["customer_ids"].append(cid)
        before_ts = r.json()["updatedAt"]
        assert r.json().get("followUp", False) is False

        baseline = _now_baseline_iso()

        r = http.patch(f"{API}/customers/{cid}", json={
            "followUp": True,
            "followUpNote": "TEST_i33 mark for follow-up",
        })
        assert r.status_code == 200, r.text
        patched = r.json()
        assert patched["followUp"] is True
        assert patched["followUpNote"] == "TEST_i33 mark for follow-up"
        assert patched["updatedAt"] > before_ts

        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        row = _find(r.json()["customers"], cid)
        assert row is not None, "customer missing in delta /api/sync"
        assert row["followUp"] is True
        assert row["updatedAt"] == patched["updatedAt"]


# ---------- 5) Cross-entity multi-op: expense + driver + vehicle ----------

class TestCrossEntityMultiOp:
    def test_create_patch_delete_across_three_entities(self, http, seed):
        # 5a) Create expense + driver + vehicle in quick succession
        exp = {
            "id": f"TEST_i33-exp-{seed['tag']}",
            "adminId": seed["adminId"],
            "date": "2026-01-15",
            "amount": 250,
            "category": "TEST_i33 fuel",
        }
        drv = {
            "id": f"TEST_i33-drv-{seed['tag']}",
            "adminId": seed["adminId"],
            "name": "TEST_i33 Driver",
            "driverType": "salaried",
            "monthlySalary": 15000,
        }
        veh = {
            "id": f"TEST_i33-veh-{seed['tag']}",
            "adminId": seed["adminId"],
            "number": f"TEST-{seed['tag']}",
            "label": "TEST_i33 lorry",
        }

        r = http.post(f"{API}/expenses", json=exp);    assert r.status_code == 200, r.text
        r = http.post(f"{API}/drivers", json=drv);     assert r.status_code == 200, r.text
        r = http.post(f"{API}/vehicles", json=veh);    assert r.status_code == 200, r.text
        seed["expense_ids"].append(exp["id"])
        seed["driver_ids"].append(drv["id"])
        seed["vehicle_ids"].append(veh["id"])

        # 5b) GET /api/sync with no since returns all three
        r = http.get(f"{API}/sync")
        assert r.status_code == 200
        body = r.json()
        assert _find(body["expenses"], exp["id"]) is not None, "expense missing in full sync"
        assert _find(body["drivers"], drv["id"]) is not None, "driver missing in full sync"
        assert _find(body["vehicles"], veh["id"]) is not None, "vehicle missing in full sync"

        # 5c) PATCH each, then verify delta reflects updates
        baseline = _now_baseline_iso()

        r = http.patch(f"{API}/expenses/{exp['id']}", json={"amount": 400});      assert r.status_code == 200
        r = http.patch(f"{API}/drivers/{drv['id']}", json={"monthlySalary": 17500}); assert r.status_code == 200
        r = http.patch(f"{API}/vehicles/{veh['id']}", json={"label": "TEST_i33 lorry v2"}); assert r.status_code == 200

        r = http.get(f"{API}/sync", params={"since": baseline})
        assert r.status_code == 200
        body = r.json()
        e = _find(body["expenses"], exp["id"])
        d = _find(body["drivers"], drv["id"])
        v = _find(body["vehicles"], veh["id"])
        assert e and e["amount"] == 400, "expense patch not in delta"
        assert d and d["monthlySalary"] == 17500, "driver patch not in delta"
        assert v and v["label"] == "TEST_i33 lorry v2", "vehicle patch not in delta"

        # 5d) DELETE each — must produce tombstones in delta
        del_baseline = _now_baseline_iso()

        assert http.delete(f"{API}/expenses/{exp['id']}").status_code == 200
        assert http.delete(f"{API}/drivers/{drv['id']}").status_code == 200
        assert http.delete(f"{API}/vehicles/{veh['id']}").status_code == 200

        r = http.get(f"{API}/sync", params={"since": del_baseline})
        assert r.status_code == 200
        body = r.json()
        for coll, rid in (("expenses", exp["id"]), ("drivers", drv["id"]), ("vehicles", veh["id"])):
            row = _find(body[coll], rid)
            assert row is not None, f"tombstone missing for {coll}/{rid}"
            assert row.get("deleted") is True, f"{coll}/{rid} not marked deleted"

        # And the live list endpoints must not include them
        assert exp["id"] not in [r["id"] for r in http.get(f"{API}/expenses").json()]
        assert drv["id"] not in [r["id"] for r in http.get(f"{API}/drivers").json()]
        assert veh["id"] not in [r["id"] for r in http.get(f"{API}/vehicles").json()]


# ---------- 6) Idempotency: POST /api/trips and /api/payments ----------

class TestIdempotency:
    def test_double_post_trip_same_id_yields_single_row(self, http, seed):
        fixed_id = f"TEST_i33-idem-trip-{seed['tag']}"
        payload = {
            "id": fixed_id,
            "adminId": seed["adminId"],
            "customerId": seed["customerId"],
            "materialId": seed["materialId"],
            "date": "2026-01-15",
            "status": "draft",
            "dcNo": "i33-IDEMP",
        }
        r1 = http.post(f"{API}/trips", json=payload)
        r2 = http.post(f"{API}/trips", json=payload)
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json()["id"] == fixed_id and r2.json()["id"] == fixed_id
        # Same createdAt on both responses — proof server did NOT insert twice
        assert r1.json()["createdAt"] == r2.json()["createdAt"]
        seed["trip_ids"].append(fixed_id)

        # Verify only 1 row in /api/sync
        r = http.get(f"{API}/sync")
        matches = [t for t in r.json()["trips"] if t["id"] == fixed_id]
        assert len(matches) == 1, f"expected 1 trip, got {len(matches)}"

    def test_double_post_payment_same_id_yields_single_row(self, http, seed):
        fixed_id = f"TEST_i33-idem-pay-{seed['tag']}"
        payload = {
            "id": fixed_id,
            "adminId": seed["adminId"],
            "customerId": seed["customerId"],
            "date": "2026-01-15",
            "amount": 1234,
            "method": "Cash",
        }
        r1 = http.post(f"{API}/payments", json=payload)
        r2 = http.post(f"{API}/payments", json=payload)
        assert r1.status_code == 200 and r2.status_code == 200
        assert r1.json()["id"] == fixed_id and r2.json()["id"] == fixed_id
        assert r1.json()["createdAt"] == r2.json()["createdAt"]
        seed["payment_ids"].append(fixed_id)

        r = http.get(f"{API}/sync")
        matches = [p for p in r.json()["payments"] if p["id"] == fixed_id]
        assert len(matches) == 1, f"expected 1 payment, got {len(matches)}"


# ---------- 7) Sanity: /api/sync shape (no ObjectId leaks) ----------

class TestSyncShape:
    def test_sync_full_pull_shape_and_no_object_id_leak(self, http):
        r = http.get(f"{API}/sync")
        assert r.status_code == 200
        body = r.json()
        expected = [
            "serverTime", "users", "customers", "materials", "vehicles",
            "drivers", "trips", "payments", "expenses", "attendances",
            "quotes", "purchase_bills", "supervisor_ledger",
        ]
        for k in expected:
            assert k in body, f"/api/sync missing '{k}'"
        for k in expected:
            if k == "serverTime":
                continue
            assert isinstance(body[k], list)
            for row in body[k]:
                assert "_id" not in row, f"_id leaked in {k}"


# ---------- Cleanup verification ----------

def test_module_cleanup_verification(http, seed):
    """After module teardown-in-progress, confirm every row we created is
    soft-deleted / gone from live list endpoints. Run this LAST."""
    # Explicit best-effort soft delete pass to make the assertion deterministic
    for coll, ids in (
        ("trips", seed["trip_ids"]),
        ("payments", seed["payment_ids"]),
        ("supervisor_ledger", seed["ledger_ids"]),
        ("expenses", seed["expense_ids"]),
        ("drivers", seed["driver_ids"]),
        ("vehicles", seed["vehicle_ids"]),
    ):
        for rid in ids:
            try:
                http.delete(f"{API}/{coll}/{rid}")
            except Exception:
                pass

    for coll, ids in (
        ("trips", seed["trip_ids"]),
        ("payments", seed["payment_ids"]),
        ("supervisor_ledger", seed["ledger_ids"]),
        ("expenses", seed["expense_ids"]),
        ("drivers", seed["driver_ids"]),
        ("vehicles", seed["vehicle_ids"]),
    ):
        live = {r["id"] for r in http.get(f"{API}/{coll}").json()}
        for rid in ids:
            assert rid not in live, f"{coll}/{rid} still live after soft-delete"
