# Iteration 96: Business Type based feature permissions (defaults, override, 403 guards, PATCH reset)
import os
import time
import json
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SA = {"X-User-Id": "s1"}
RAVI_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"

MS_OFF = {"canAccessVehicles", "canAccessDrivers", "canAddVehicle", "canAddDriver",
          "canMarkAttendance", "canCreateBill"}

_ts = str(int(time.time()))[-5:]
CREATED = {"users": [], "vehicles": [], "customers": [], "trips": [], "drivers": []}


def _mk_admin(bt, phone_suffix, pin, headers=None, permissions=None):
    body = {"name": f"TEST_{bt}_{_ts}", "phone": f"97{_ts}{phone_suffix}", "pin": pin,
            "role": "admin", "businessType": bt, "status": "active"}
    if permissions is not None:
        body["permissions"] = permissions
    for _ in range(5):
        r = requests.post(f"{API}/users", json=body, headers=headers or {})
        if "already uses this password" in r.text:
            body["pin"] = _pin(0)
            continue
        break
    assert r.status_code == 200, r.text
    u = r.json()
    CREATED["users"].append(u["id"])
    return u


import random
_used = set()


def _pin(n):
    # random 4-digit pins (backend rejects duplicate admin PINs)
    while True:
        p = f"{random.randint(1000, 9999)}"
        if p not in _used:
            _used.add(p)
            return p


@pytest.fixture(scope="module")
def admins():
    ms = _mk_admin("material_supplier", "001", _pin(11))
    vo = _mk_admin("vehicle_owner", "002", _pin(23))
    both = _mk_admin("both", "003", _pin(37))
    yield {"ms": ms, "vo": vo, "both": both}
    # teardown
    for coll in ("trips", "vehicles", "customers", "drivers"):
        for oid in CREATED[coll]:
            requests.delete(f"{API}/{coll}/{oid}", headers=SA)
    for uid in CREATED["users"]:
        requests.delete(f"{API}/users/{uid}", headers=SA)


# --- Defaults at creation ---
class TestDefaults:
    def test_material_supplier_defaults(self, admins):
        p = admins["ms"]["permissions"]
        for k, v in p.items():
            assert v == (k not in MS_OFF), f"{k}={v}"

    def test_vehicle_owner_defaults(self, admins):
        p = admins["vo"]["permissions"]
        assert p["canCreateBill"] is False
        assert all(v for k, v in p.items() if k != "canCreateBill"), p

    def test_both_defaults(self, admins):
        p = admins["both"]["permissions"]
        assert p["canCreateBill"] is False
        assert all(v for k, v in p.items() if k != "canCreateBill"), p

    def test_super_admin_override_kept(self):
        perms = {"canAccessVehicles": True, "canAccessDrivers": True, "canCreateBill": True,
                 "canAddVehicle": True, "canAddDriver": True, "canMarkAttendance": True}
        u = _mk_admin("material_supplier", "004", _pin(51), headers=SA, permissions=perms)
        assert u["permissions"]["canCreateBill"] is True
        assert u["permissions"]["canAccessVehicles"] is True
        g = requests.get(f"{API}/users", headers=SA).json()
        row = next(x for x in g if x["id"] == u["id"])
        assert row["permissions"]["canAccessDrivers"] is True


# --- 403 guards for material supplier ---
class TestGuards:
    @pytest.mark.parametrize("coll,body", [
        ("vehicles", {"number": "TEST_MS_V"}),
        ("drivers", {"name": "TEST_MS_D"}),
        ("attendances", {"driverId": "x", "date": "2026-01-10", "status": "present"}),
        ("driver_bhattas", {"driverId": "x", "date": "2026-01-10", "amount": 100}),
    ])
    def test_ms_blocked_post_patch_delete(self, admins, coll, body):
        h = {"X-User-Id": admins["ms"]["id"]}
        r = requests.post(f"{API}/{coll}", json=body, headers=h)
        assert r.status_code == 403, f"POST {coll} {r.status_code} {r.text}"
        assert "business type" in r.text.lower()
        r = requests.patch(f"{API}/{coll}/nonexistent", json={"x": 1}, headers=h)
        assert r.status_code == 403, f"PATCH {coll} {r.status_code}"
        r = requests.delete(f"{API}/{coll}/nonexistent", headers=h)
        assert r.status_code == 403, f"DELETE {coll} {r.status_code}"

    def test_ms_customer_and_trip_ok_driver_stripped(self, admins):
        h = {"X-User-Id": admins["ms"]["id"]}
        c = requests.post(f"{API}/customers", json={"name": f"TEST_MS_CUST_{_ts}",
                                                   "createdBy": admins["ms"]["id"]}, headers=h)
        assert c.status_code == 200, c.text
        CREATED["customers"].append(c.json()["id"])
        t = requests.post(f"{API}/trips", json={"customerId": c.json()["id"], "date": "2026-01-10",
                                               "materialId": "TEST_mat", "driverId": "TEST_drv",
                                               "createdBy": admins["ms"]["id"]}, headers=h)
        assert t.status_code == 200, t.text
        CREATED["trips"].append(t.json()["id"])
        assert t.json().get("driverId") is None

    def test_supervisor_under_ms_blocked(self, admins):
        body = {"name": f"TEST_SUP_{_ts}", "phone": f"97{_ts}005", "pin": _pin(67),
                "role": "supervisor", "createdBy": admins["ms"]["id"],
                "permissions": {"canAccessVehicles": True, "canAddVehicle": True}}
        r = requests.post(f"{API}/users", json=body, headers={"X-User-Id": admins["ms"]["id"]})
        assert r.status_code == 200, r.text
        sup = r.json()
        CREATED["users"].append(sup["id"])
        assert sup["permissions"].get("canAccessVehicles") is False
        r = requests.post(f"{API}/vehicles", json={"number": "TEST_SUP_V"}, headers={"X-User-Id": sup["id"]})
        assert r.status_code == 403, r.text

    def test_vehicle_owner_can_create_vehicle(self, admins):
        r = requests.post(f"{API}/vehicles", json={"number": f"TEST_VO_{_ts}",
                                                  "createdBy": admins["vo"]["id"]},
                          headers={"X-User-Id": admins["vo"]["id"]})
        assert r.status_code == 200, r.text
        CREATED["vehicles"].append(r.json()["id"])


# --- PATCH businessType resets ---
class TestPatchReset:
    def test_patch_biz_type_to_both_resets(self, admins):
        uid = admins["ms"]["id"]
        r = requests.patch(f"{API}/users/{uid}", json={"businessType": "both"}, headers=SA)
        assert r.status_code == 200, r.text
        g = requests.get(f"{API}/users", headers=SA).json()
        p = next(x for x in g if x["id"] == uid)["permissions"]
        assert p["canCreateBill"] is False
        assert p["canAccessVehicles"] is True and p["canAccessDrivers"] is True
        # now vehicles allowed
        r = requests.post(f"{API}/vehicles", json={"number": f"TEST_MS2_{_ts}", "createdBy": uid},
                          headers={"X-User-Id": uid})
        assert r.status_code == 200, r.text
        CREATED["vehicles"].append(r.json()["id"])

    def test_patch_back_to_ms_resets_and_cascades(self, admins):
        uid = admins["ms"]["id"]
        r = requests.patch(f"{API}/users/{uid}", json={"businessType": "material_supplier"}, headers=SA)
        assert r.status_code == 200, r.text
        g = requests.get(f"{API}/users", headers=SA).json()
        p = next(x for x in g if x["id"] == uid)["permissions"]
        assert p["canAccessVehicles"] is False and p["canCreateBill"] is False


# --- Existing admins untouched ---
class TestExistingAdmins:
    def test_existing_permissions_unchanged(self):
        snap = json.load(open("/tmp/admin_perm_snapshot.json"))
        g = requests.get(f"{API}/users", headers=SA).json()
        cur = {u["id"]: u.get("permissions") for u in g if u["id"] in snap}
        for uid, perms in snap.items():
            assert cur.get(uid) == perms, f"{uid} changed"

    def test_ravi_can_create_vehicle(self):
        r = requests.post(f"{API}/vehicles", json={"number": f"TEST_RAVI_{_ts}", "createdBy": RAVI_ID},
                          headers={"X-User-Id": RAVI_ID})
        assert r.status_code == 200, r.text
        CREATED["vehicles"].append(r.json()["id"])
