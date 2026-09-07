"""GSM Suppliers backend regression tests — iteration 9.

Scope (mirrors E1 review request for iteration 9):
  * Multiple super_admins are now allowed (previously rejected).
  * cleanup-duplicates must NOT remove additional super_admins.
  * Phone uniqueness (POST + PATCH) still enforced.
  * PIN uniqueness within role (admin + super_admin) still enforced.
  * Forgot PIN wizard end-to-end still works.
  * Trip denormalisation on create + backfill.
  * Attendance CRUD + inclusion in /api/sync.
  * Driver monthlySalary persistence.
"""
import os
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


# -------- Users: multiple super_admin ALLOWED + dup rules --------

class TestMultipleSuperAdmins:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.users.delete_many({"id": {"$in": cls.created_ids}})

    def test_allow_second_super_admin(self):
        existing = DB.users.find_one({"role": "super_admin"})
        assert existing is not None, "seed super_admin missing; cannot test"
        body = {
            "name": f"{_tag()}_SecondSuper",
            "phone": "9000009901",
            "pin": "9911",
            "role": "super_admin",
        }
        r = requests.post(f"{API}/users", json=body)
        assert r.status_code == 200, f"Expected 200 (rule removed), got {r.status_code}: {r.text}"
        data = r.json()
        assert data["role"] == "super_admin"
        assert data["id"] and isinstance(data["id"], str)
        self.__class__.created_ids.append(data["id"])
        # Confirm two super_admins are present in DB
        count = DB.users.count_documents({"role": "super_admin"})
        assert count >= 2, f"Expected >=2 super_admins in DB, got {count}"

    def test_cleanup_does_not_trim_second_super_admin(self):
        # Create a second super_admin inline so this test is independent of
        # other tests running in parallel.
        body = {
            "name": f"{_tag()}_CleanupSuper",
            "phone": "9000009902",
            "pin": "9922",
            "role": "super_admin",
        }
        rc = requests.post(f"{API}/users", json=body)
        assert rc.status_code == 200, rc.text
        self.__class__.created_ids.append(rc.json()["id"])
        super_before = DB.users.count_documents({"role": "super_admin"})
        assert super_before >= 2

        r = requests.post(f"{API}/users/cleanup-duplicates")
        assert r.status_code == 200, r.text
        data = r.json()
        # The freshly-created super_admin must NOT be in the removed list.
        assert rc.json()["id"] not in data["removed"], (
            "cleanup removed our second super_admin"
        )
        # kept + removed must equal total users in DB right now
        assert data["kept"] == DB.users.count_documents({})
        # Two super_admins survive
        super_after = DB.users.count_documents({"role": "super_admin"})
        assert super_after >= 2, (
            f"expected >=2 super_admins after cleanup, got {super_after}"
        )


class TestPhoneUniqueness:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.users.delete_many({"id": {"$in": cls.created_ids}})

    def test_reject_duplicate_phone_on_create(self):
        u1 = {"name": _tag(), "phone": "9000000110", "pin": "5551", "role": "admin"}
        r1 = requests.post(f"{API}/users", json=u1)
        assert r1.status_code == 200, r1.text
        self.__class__.created_ids.append(r1.json()["id"])

        u2 = {"name": _tag(), "phone": "9000000110", "pin": "5552", "role": "supervisor"}
        r2 = requests.post(f"{API}/users", json=u2)
        assert r2.status_code == 400
        assert "phone already exists" in r2.json()["detail"].lower()

    def test_reject_duplicate_phone_on_patch(self):
        a = {"name": _tag(), "phone": "9000000130", "pin": "3331", "role": "supervisor"}
        b = {"name": _tag(), "phone": "9000000131", "pin": "3332", "role": "supervisor"}
        ra = requests.post(f"{API}/users", json=a); assert ra.status_code == 200
        rb = requests.post(f"{API}/users", json=b); assert rb.status_code == 200
        self.__class__.created_ids += [ra.json()["id"], rb.json()["id"]]
        rp = requests.patch(f"{API}/users/{rb.json()['id']}", json={"phone": "9000000130"})
        assert rp.status_code == 400
        assert "phone already exists" in rp.json()["detail"].lower()


class TestPinUniquenessWithinRole:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.users.delete_many({"id": {"$in": cls.created_ids}})

    def test_two_admins_same_pin_rejected(self):
        u1 = {"name": _tag(), "phone": "9000000210", "pin": "7777", "role": "admin"}
        r1 = requests.post(f"{API}/users", json=u1)
        assert r1.status_code == 200, r1.text
        self.__class__.created_ids.append(r1.json()["id"])

        u2 = {"name": _tag(), "phone": "9000000211", "pin": "7777", "role": "admin"}
        r2 = requests.post(f"{API}/users", json=u2)
        assert r2.status_code == 400
        assert "uses this password" in r2.json()["detail"]

    def test_two_super_admins_same_pin_rejected(self):
        # Seed super_admin (Sandeep) has pin 1111. Create a new super_admin
        # with a unique pin first, then try another with the SAME pin to check
        # the within-role check still fires now that multiple supers are OK.
        u1 = {"name": _tag(), "phone": "9000000220", "pin": "6161", "role": "super_admin"}
        r1 = requests.post(f"{API}/users", json=u1)
        assert r1.status_code == 200, r1.text
        self.__class__.created_ids.append(r1.json()["id"])

        u2 = {"name": _tag(), "phone": "9000000221", "pin": "6161", "role": "super_admin"}
        r2 = requests.post(f"{API}/users", json=u2)
        assert r2.status_code == 400
        assert "uses this password" in r2.json()["detail"]


# -------- Forgot PIN wizard --------

@pytest.fixture(scope="module")
def forgot_user():
    tag = _tag()
    body = {
        "name": f"{tag}_Forgot",
        "phone": "9000000350",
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
    def test_full_flow(self, forgot_user):
        r = requests.post(f"{API}/forgot-pin/start",
                          json={"role": "admin", "phone": "9000000350"})
        assert r.status_code == 200, r.text
        assert r.json()["question"] == "Favourite food?"

        # Wrong answer
        rw = requests.post(f"{API}/forgot-pin/verify",
                           json={"role": "admin", "phone": "9000000350", "answer": "wrong"})
        assert rw.status_code == 400

        # Right answer with normalisation
        rv = requests.post(f"{API}/forgot-pin/verify",
                           json={"role": "admin", "phone": "9000000350", "answer": "  BIRYANI  "})
        assert rv.status_code == 200, rv.text
        token = rv.json()["resetToken"]
        assert isinstance(token, str) and len(token) > 10

        # Reset with token
        rr = requests.post(f"{API}/forgot-pin/reset",
                           json={"resetToken": token, "newPin": "9797"})
        assert rr.status_code == 200
        # Sign in with new PIN
        rsi = requests.post(f"{API}/signin", json={"role": "admin", "pin": "9797"})
        assert rsi.status_code == 200


# -------- Attendance CRUD + sync inclusion --------

class TestAttendance:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.attendances.delete_many({"id": {"$in": cls.created_ids}})

    def test_create_patch_delete_and_sync(self):
        body = {"driverId": "drv_test", "date": "2026-01-01", "status": "present", "note": "TEST"}
        r = requests.post(f"{API}/attendances", json=body)
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        self.__class__.created_ids.append(aid)

        rp = requests.patch(f"{API}/attendances/{aid}", json={"status": "half"})
        assert rp.status_code == 200
        assert rp.json()["status"] == "half"

        # /api/sync includes attendances collection
        rs = requests.get(f"{API}/sync")
        assert rs.status_code == 200
        assert "attendances" in rs.json()
        assert any(a["id"] == aid for a in rs.json()["attendances"])

        rd = requests.delete(f"{API}/attendances/{aid}")
        assert rd.status_code == 200


# -------- Driver monthlySalary --------

class TestDriverSalary:
    created_ids: list = []

    @classmethod
    def teardown_class(cls):
        if cls.created_ids:
            DB.drivers.delete_many({"id": {"$in": cls.created_ids}})

    def test_persistence(self):
        body = {"name": _tag(), "phone": "9000091000", "monthlySalary": 15000.5}
        r = requests.post(f"{API}/drivers", json=body)
        assert r.status_code == 200, r.text
        self.__class__.created_ids.append(r.json()["id"])
        assert r.json()["monthlySalary"] == pytest.approx(15000.5)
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

    def test_trip_denormalized_on_create(self):
        cust = self._mk("customers", {"name": "TEST_Cust1", "phone": "9"})
        mat = self._mk("materials", {"name": "TEST_Sand", "unit": "cft"})
        veh = self._mk("vehicles", {"number": "TEST_AB01"})
        drv = self._mk("drivers", {"name": "TEST_DrvX", "phone": "9"})
        trip = self._mk("trips", {
            "customerId": cust["id"], "date": "2026-01-01",
            "materialId": mat["id"], "vehicleId": veh["id"], "driverId": drv["id"],
            "quantity": 10, "rate": 100, "amount": 1000,
            "customerName": "TEST_Cust1", "materialName": "TEST_Sand",
            "vehicleNumber": "TEST_AB01", "driverName": "TEST_DrvX",
        })
        doc = DB.trips.find_one({"id": trip["id"]})
        assert doc.get("materialName") == "TEST_Sand"
        assert doc.get("customerName") == "TEST_Cust1"
        assert doc.get("vehicleNumber") == "TEST_AB01"
        assert doc.get("driverName") == "TEST_DrvX"

    def test_backfill_denorm(self):
        cust = self._mk("customers", {"name": "TEST_Cust2"})
        mat = self._mk("materials", {"name": "TEST_Bricks"})
        trip = self._mk("trips", {
            "customerId": cust["id"], "date": "2026-01-02",
            "materialId": mat["id"], "quantity": 1, "rate": 1, "amount": 1,
        })
        doc0 = DB.trips.find_one({"id": trip["id"]})
        assert not doc0.get("materialName")
        r = requests.post(f"{API}/trips/backfill-denorm")
        assert r.status_code == 200, r.text
        data = r.json()
        assert "updated" in data and "total" in data
        assert data["updated"] >= 1
        doc1 = DB.trips.find_one({"id": trip["id"]})
        assert doc1.get("materialName") == "TEST_Bricks"
        assert doc1.get("customerName") == "TEST_Cust2"
