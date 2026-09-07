"""GSM Suppliers backend regression tests — iteration 8.

Scope (mirrors E1 review request):
  * one Super Admin only + duplicate phone/PIN rejection
  * user cleanup-duplicates endpoint
  * forgot-pin wizard (start/verify/reset) with answer normalisation
  * reset token single-use + TTL
  * attendance CRUD + inclusion in /api/sync
  * driver monthlySalary persistence
  * trip denormalisation (materialName/customerName/vehicleNumber/driverName)
    on create + /api/trips/backfill-denorm

Note: uses live MongoDB — creates and cleans up TEST_ prefixed records.
"""
import os
import time
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE}/api"

MONGO = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
DB = MONGO[os.environ.get("DB_NAME", "test_database")]


def _tag() -> str:
    return f"TEST_{uuid.uuid4().hex[:8]}"


# -------- Health / bootstrap --------

class TestHealth:
    def test_health(self):
        r = requests.get(f"{API}/health")
        assert r.status_code == 200
        assert r.json()["ok"] is True

    def test_bootstrap_status_has_users(self):
        r = requests.get(f"{API}/bootstrap")
        assert r.status_code == 200
        assert r.json()["hasUsers"] is True


# -------- Users: single super admin + dup rules --------

class TestUserRules:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.users.delete_many({"id": {"$in": cls.created_ids}})

    def test_reject_second_super_admin(self):
        # Ensure at least one super admin exists
        existing = DB.users.find_one({"role": "super_admin"})
        if not existing:
            pytest.skip("no seeded super_admin; nothing to test")
        body = {
            "name": f"{_tag()}_2ndSuper",
            "phone": "9000000001",
            "pin": "9911",
            "role": "super_admin",
        }
        r = requests.post(f"{API}/users", json=body)
        assert r.status_code == 400
        assert "Super Admin already exists" in r.json().get("detail", "")

    def test_reject_duplicate_phone(self):
        u1 = {
            "name": _tag(),
            "phone": "9000000010",
            "pin": "5551",
            "role": "admin",
        }
        r1 = requests.post(f"{API}/users", json=u1)
        assert r1.status_code == 200, r1.text
        self.__class__.created_ids.append(r1.json()["id"])

        u2 = {
            "name": _tag(),
            "phone": "9000000010",  # duplicate phone (different role)
            "pin": "5552",
            "role": "supervisor",
        }
        r2 = requests.post(f"{API}/users", json=u2)
        assert r2.status_code == 400
        assert "phone already exists" in r2.json()["detail"].lower()

    def test_reject_duplicate_pin_within_role(self):
        u1 = {
            "name": _tag(),
            "phone": "9000000020",
            "pin": "7777",
            "role": "admin",
        }
        r1 = requests.post(f"{API}/users", json=u1)
        assert r1.status_code == 200, r1.text
        self.__class__.created_ids.append(r1.json()["id"])

        u2 = {
            "name": _tag(),
            "phone": "9000000021",
            "pin": "7777",  # same pin, same role
            "role": "admin",
        }
        r2 = requests.post(f"{API}/users", json=u2)
        assert r2.status_code == 400
        assert "uses this password" in r2.json()["detail"]

    def test_patch_reject_duplicate_phone(self):
        # create A + B, then try to patch B's phone to A's phone
        a = {"name": _tag(), "phone": "9000000030", "pin": "3331", "role": "supervisor"}
        b = {"name": _tag(), "phone": "9000000031", "pin": "3332", "role": "supervisor"}
        ra = requests.post(f"{API}/users", json=a); assert ra.status_code == 200
        rb = requests.post(f"{API}/users", json=b); assert rb.status_code == 200
        self.__class__.created_ids += [ra.json()["id"], rb.json()["id"]]
        rp = requests.patch(f"{API}/users/{rb.json()['id']}", json={"phone": "9000000030"})
        assert rp.status_code == 400
        assert "phone already exists" in rp.json()["detail"].lower()


# -------- cleanup-duplicates --------

class TestCleanupDuplicates:
    seeded_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.seeded_ids:
            DB.users.delete_many({"id": {"$in": cls.seeded_ids}})

    def test_cleanup_removes_duplicates(self):
        # Insert 2 users with same phone directly into mongo
        p_norm = "9111222333"
        id_old = f"TEST_{uuid.uuid4().hex[:8]}"
        id_new = f"TEST_{uuid.uuid4().hex[:8]}"
        DB.users.insert_many([
            {
                "id": id_old,
                "name": "TEST_DupA",
                "phone": p_norm,
                "phoneNorm": p_norm,
                "pin": "8881",
                "role": "admin",
                "createdAt": "2020-01-01T00:00:00+00:00",
                "disabled": False,
            },
            {
                "id": id_new,
                "name": "TEST_DupB",
                "phone": p_norm,
                "phoneNorm": p_norm,
                "pin": "8882",
                "role": "supervisor",
                "createdAt": "2025-01-01T00:00:00+00:00",
                "disabled": False,
            },
        ])
        self.__class__.seeded_ids += [id_old, id_new]

        r = requests.post(f"{API}/users/cleanup-duplicates")
        assert r.status_code == 200, r.text
        data = r.json()
        assert id_new in data["removed"]  # newer removed
        assert id_old not in data["removed"]  # oldest survives
        # oldest survives
        assert DB.users.find_one({"id": id_old}) is not None
        assert DB.users.find_one({"id": id_new}) is None


# -------- Forgot PIN wizard --------

@pytest.fixture(scope="module")
def forgot_user():
    """Create a fresh admin with a known question/answer for the wizard tests."""
    tag = _tag()
    body = {
        "name": f"{tag}_Forgot",
        "phone": "9000000050",
        "pin": "4141",
        "role": "admin",
        "securityQuestion": "Favourite food?",
        "securityAnswer": "Biryani",
    }
    r = requests.post(f"{API}/users", json=body)
    assert r.status_code == 200, r.text
    yield r.json()
    DB.users.delete_one({"id": r.json()["id"]})


class TestForgotPin:
    def test_start_returns_question(self, forgot_user):
        r = requests.post(
            f"{API}/forgot-pin/start",
            json={"role": "admin", "phone": "9000000050"},
        )
        assert r.status_code == 200, r.text
        assert r.json()["question"] == "Favourite food?"

    def test_verify_wrong_answer_returns_400(self, forgot_user):
        r = requests.post(
            f"{API}/forgot-pin/verify",
            json={"role": "admin", "phone": "9000000050", "answer": "Pizza"},
        )
        assert r.status_code == 400

    def test_verify_normalized_answer(self, forgot_user):
        # NFKC + trim + collapse + casefold — " BIRYANI " should match "Biryani"
        r = requests.post(
            f"{API}/forgot-pin/verify",
            json={"role": "admin", "phone": "9000000050", "answer": "  BIRYANI  "},
        )
        assert r.status_code == 200, r.text
        token = r.json()["resetToken"]
        assert isinstance(token, str) and len(token) > 10

        # Reset with token
        r2 = requests.post(
            f"{API}/forgot-pin/reset",
            json={"resetToken": token, "newPin": "9797"},
        )
        assert r2.status_code == 200, r2.text
        assert r2.json()["ok"] is True

        # Same token second use must fail
        r3 = requests.post(
            f"{API}/forgot-pin/reset",
            json={"resetToken": token, "newPin": "9898"},
        )
        assert r3.status_code == 400

        # Sign in with new PIN
        rsi = requests.post(f"{API}/signin", json={"role": "admin", "pin": "9797"})
        assert rsi.status_code == 200

    def test_rate_limit_lockout(self):
        """5 wrong attempts should lock the account for 15 min (429)."""
        # Fresh isolated user to avoid interfering with above tests
        body = {
            "name": _tag(),
            "phone": "9000000060",
            "pin": "2020",
            "role": "supervisor",
            "securityQuestion": "Pet?",
            "securityAnswer": "Kitty",
        }
        rc = requests.post(f"{API}/users", json=body)
        assert rc.status_code == 200
        uid = rc.json()["id"]
        try:
            for _ in range(5):
                requests.post(
                    f"{API}/forgot-pin/verify",
                    json={"role": "supervisor", "phone": "9000000060", "answer": "wrong"},
                )
            r = requests.post(
                f"{API}/forgot-pin/verify",
                json={"role": "supervisor", "phone": "9000000060", "answer": "Kitty"},
            )
            assert r.status_code == 429
            assert "Too many failed attempts" in r.json()["detail"]
        finally:
            DB.users.delete_one({"id": uid})


# -------- Attendance CRUD + sync inclusion --------

class TestAttendance:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.attendances.delete_many({"id": {"$in": cls.created_ids}})

    def test_create_and_list(self):
        body = {
            "driverId": "drv_test",
            "date": "2026-01-01",
            "status": "present",
            "note": "TEST",
        }
        r = requests.post(f"{API}/attendances", json=body)
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        self.__class__.created_ids.append(aid)
        # verify list contains it
        rl = requests.get(f"{API}/attendances")
        assert rl.status_code == 200
        assert any(a["id"] == aid for a in rl.json())

    def test_sync_includes_attendances(self):
        r = requests.get(f"{API}/sync")
        assert r.status_code == 200
        assert "attendances" in r.json()

    def test_patch_and_delete(self):
        body = {"driverId": "drv_p", "date": "2026-01-02", "status": "absent"}
        r = requests.post(f"{API}/attendances", json=body)
        aid = r.json()["id"]
        rp = requests.patch(f"{API}/attendances/{aid}", json={"status": "half"})
        assert rp.status_code == 200
        assert rp.json()["status"] == "half"
        rd = requests.delete(f"{API}/attendances/{aid}")
        assert rd.status_code == 200


# -------- Driver monthlySalary --------

class TestDriverSalary:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.drivers.delete_many({"id": {"$in": cls.created_ids}})

    def test_driver_persists_monthly_salary(self):
        body = {"name": _tag(), "phone": "9000090000", "monthlySalary": 15000.5}
        r = requests.post(f"{API}/drivers", json=body)
        assert r.status_code == 200, r.text
        self.__class__.created_ids.append(r.json()["id"])
        assert r.json()["monthlySalary"] == pytest.approx(15000.5)
        # GET to verify persistence
        rl = requests.get(f"{API}/drivers")
        row = next((d for d in rl.json() if d["id"] == r.json()["id"]), None)
        assert row is not None
        assert row["monthlySalary"] == pytest.approx(15000.5)


# -------- Trip denormalisation + backfill --------

class TestTripDenorm:
    created: dict = {"customers": [], "materials": [], "vehicles": [], "drivers": [], "trips": []}

    @classmethod
    def teardown_class(cls):
        for coll, ids in cls.created.items():
            if ids:
                DB[coll].delete_many({"id": {"$in": ids}})

    def _mk(self, kind: str, body: dict):
        r = requests.post(f"{API}/{kind}", json=body)
        assert r.status_code == 200, r.text
        self.__class__.created[kind].append(r.json()["id"])
        return r.json()

    def test_trip_stored_with_denormalized_names(self):
        cust = self._mk("customers", {"name": "TEST_Cust1", "phone": "9"})
        mat = self._mk("materials", {"name": "TEST_Sand", "unit": "cft"})
        veh = self._mk("vehicles", {"number": "TEST_AB01"})
        drv = self._mk("drivers", {"name": "TEST_DrvX", "phone": "9"})
        trip_body = {
            "customerId": cust["id"],
            "date": "2026-01-01",
            "materialId": mat["id"],
            "vehicleId": veh["id"],
            "driverId": drv["id"],
            "quantity": 10, "rate": 100, "amount": 1000,
            # frontend passes these on create — server does not auto-fill them,
            # so we send them explicitly (matches store.ts addTrip).
            "customerName": "TEST_Cust1",
            "materialName": "TEST_Sand",
            "vehicleNumber": "TEST_AB01",
            "driverName": "TEST_DrvX",
        }
        trip = self._mk("trips", trip_body)
        # read back from mongo directly
        doc = DB.trips.find_one({"id": trip["id"]})
        assert doc is not None
        assert doc.get("materialName") == "TEST_Sand"
        assert doc.get("customerName") == "TEST_Cust1"
        assert doc.get("vehicleNumber") == "TEST_AB01"
        assert doc.get("driverName") == "TEST_DrvX"

    def test_backfill_fills_missing_names(self):
        # create trip WITHOUT names, then backfill
        cust = self._mk("customers", {"name": "TEST_Cust2"})
        mat = self._mk("materials", {"name": "TEST_Bricks"})
        trip = self._mk("trips", {
            "customerId": cust["id"],
            "date": "2026-01-02",
            "materialId": mat["id"],
            "quantity": 1, "rate": 1, "amount": 1,
        })
        # confirm names missing initially
        doc0 = DB.trips.find_one({"id": trip["id"]})
        assert not doc0.get("materialName")
        # backfill
        r = requests.post(f"{API}/trips/backfill-denorm")
        assert r.status_code == 200, r.text
        data = r.json()
        assert "updated" in data and "total" in data
        assert data["updated"] >= 1
        # verify names filled
        doc1 = DB.trips.find_one({"id": trip["id"]})
        assert doc1.get("materialName") == "TEST_Bricks"
        assert doc1.get("customerName") == "TEST_Cust2"
