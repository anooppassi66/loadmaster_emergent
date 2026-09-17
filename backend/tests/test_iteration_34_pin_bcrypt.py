"""
Iteration 34 — Backend regression for PIN bcrypt migration.

Covers:
  1. Sign-in (bcrypt path) for super_admin / admin / supervisor
  2. Wrong PIN => 401
  3. Rate limit => 429 after 5 wrong PIN attempts against same phone
  4. POST /users creates a user with pinHash (no `pin` in response)
  5. PATCH /users/{uid} rotates PIN (bcrypt-aware)
  6. Duplicate-PIN uniqueness within role, cross-role allowed
  7. Startup migration idempotency (GET /api/sync + Mongo direct check)
  8. Forgot-PIN reset end-to-end (uses a fresh test supervisor)
  9. Bootstrap 400 when users already exist

Run:
    pytest backend/tests/test_iteration_34_pin_bcrypt.py -v \
        --junitxml=/app/test_reports/pytest/iteration_34.xml
"""
import asyncio
import os
import time
import uuid
import pytest
import requests
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

BASE_URL = "http://localhost:8001"
API = f"{BASE_URL}/api"

# Known seeded credentials (see /app/memory/test_credentials.md)
SUPER_ADMIN = {"phone": "9666888937", "pin": "1111", "name": "Sandeep"}
ADMIN = {"phone": "9666505054", "pin": "9666", "name": "Ravindar"}
SUPERVISOR = {"phone": "9666622222", "pin": "2222", "name": "Giri"}

# Track ids we create so we can hard-delete at end.
_CREATED_IDS: list[str] = []


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


# --------------------------------------------------------------------
# 1) Sign-in bcrypt path
# --------------------------------------------------------------------
@pytest.mark.parametrize("who", [SUPER_ADMIN, ADMIN, SUPERVISOR])
def test_signin_bcrypt_path(s, who):
    r = s.post(f"{API}/signin", json={"phone": who["phone"], "pin": who["pin"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert "pin" not in body, f"Response leaked plaintext pin: {body}"
    ph = body.get("pinHash") or ""
    assert ph.startswith("$2"), f"pinHash missing/invalid: {ph!r}"
    assert body["phone"] == who["phone"]
    assert body["name"] == who["name"]


# --------------------------------------------------------------------
# 2) Wrong PIN => 401 with expected message
# --------------------------------------------------------------------
def test_signin_wrong_pin_401(s):
    # Use ADMIN so we don't touch the rate-limit key we use in test #3.
    r = s.post(f"{API}/signin", json={"phone": ADMIN["phone"], "pin": "0001"})
    assert r.status_code == 401, r.text
    assert "do not match" in r.json().get("detail", "").lower()


# --------------------------------------------------------------------
# 3) Rate limit: 5 wrong attempts => 429 (uses fake phone so it can't
#    lock out any real user credentials used elsewhere in the suite)
# --------------------------------------------------------------------
def test_signin_rate_limit_after_five_fails(s):
    fake_phone = "9000000001"  # never-provisioned
    got_429 = False
    for i in range(7):
        r = s.post(f"{API}/signin", json={"phone": fake_phone, "pin": "0000"})
        if r.status_code == 429:
            got_429 = True
            assert "too many" in r.json().get("detail", "").lower()
            break
        assert r.status_code == 401, f"attempt {i+1}: unexpected {r.status_code}: {r.text}"
    assert got_429, "Expected 429 after ≤6 consecutive wrong attempts"


# --------------------------------------------------------------------
# 4) Create user — hashed PIN, no plaintext in response
# --------------------------------------------------------------------
def test_create_user_hashes_pin(s):
    tag = uuid.uuid4().hex[:6]
    phone = f"90000{tag[:5]}"
    body = {
        "name": f"TEST_i34_sup_{tag}",
        "phone": phone,
        "pin": "5678",
        "role": "supervisor",
        "createdBy": None,
    }
    r = s.post(f"{API}/users", json=body)
    assert r.status_code == 200, r.text
    created = r.json()
    _CREATED_IDS.append(created["id"])
    assert "pin" not in created, f"Leaked plaintext pin: {created}"
    assert (created.get("pinHash") or "").startswith("$2")

    # Sign-in with the new credential works
    r2 = s.post(f"{API}/signin", json={"phone": phone, "pin": "5678"})
    assert r2.status_code == 200, r2.text
    assert "pin" not in r2.json()

    # Cleanup: delete
    d = s.delete(f"{API}/users/{created['id']}")
    assert d.status_code == 200
    _CREATED_IDS.remove(created["id"])


# --------------------------------------------------------------------
# 5) PATCH user rotates PIN correctly
# --------------------------------------------------------------------
def test_patch_user_rotates_pin(s):
    # Create a throwaway supervisor
    tag = uuid.uuid4().hex[:6]
    phone = f"91000{tag[:5]}"
    r = s.post(
        f"{API}/users",
        json={"name": f"TEST_i34_rot_{tag}", "phone": phone, "pin": "1234", "role": "supervisor"},
    )
    assert r.status_code == 200, r.text
    uid = r.json()["id"]
    _CREATED_IDS.append(uid)

    # old pin works
    assert s.post(f"{API}/signin", json={"phone": phone, "pin": "1234"}).status_code == 200

    # rotate
    r2 = s.patch(f"{API}/users/{uid}", json={"pin": "4321"})
    assert r2.status_code == 200, r2.text
    body = r2.json()
    assert "pin" not in body
    assert (body.get("pinHash") or "").startswith("$2")

    # old fails, new works
    assert s.post(f"{API}/signin", json={"phone": phone, "pin": "1234"}).status_code == 401
    assert s.post(f"{API}/signin", json={"phone": phone, "pin": "4321"}).status_code == 200

    s.delete(f"{API}/users/{uid}")
    _CREATED_IDS.remove(uid)


# --------------------------------------------------------------------
# 6) Duplicate PIN uniqueness within role, cross-role allowed
# --------------------------------------------------------------------
def test_duplicate_pin_same_role_rejected_cross_role_allowed(s):
    tag = uuid.uuid4().hex[:6]

    # Create an admin with a fresh PIN
    admin_pin = "8765"
    admin_phone = f"92000{tag[:5]}"
    r = s.post(
        f"{API}/users",
        json={
            "name": f"TEST_i34_adm_{tag}",
            "phone": admin_phone,
            "pin": admin_pin,
            "role": "admin",
        },
    )
    assert r.status_code == 200, r.text
    admin_id = r.json()["id"]
    _CREATED_IDS.append(admin_id)

    # A second admin with the same PIN must fail 400
    dup_phone = f"92001{tag[:5]}"
    r_dup = s.post(
        f"{API}/users",
        json={
            "name": f"TEST_i34_adm2_{tag}",
            "phone": dup_phone,
            "pin": admin_pin,
            "role": "admin",
        },
    )
    assert r_dup.status_code == 400, r_dup.text
    assert "already uses this password" in r_dup.json().get("detail", "").lower()

    # A supervisor with the SAME pin is allowed (different role)
    sup_phone = f"92002{tag[:5]}"
    r_sup = s.post(
        f"{API}/users",
        json={
            "name": f"TEST_i34_sup_{tag}",
            "phone": sup_phone,
            "pin": admin_pin,
            "role": "supervisor",
        },
    )
    assert r_sup.status_code == 200, r_sup.text
    sup_id = r_sup.json()["id"]
    _CREATED_IDS.append(sup_id)

    # Cleanup
    s.delete(f"{API}/users/{admin_id}")
    s.delete(f"{API}/users/{sup_id}")
    _CREATED_IDS.remove(admin_id)
    _CREATED_IDS.remove(sup_id)


# --------------------------------------------------------------------
# 7) Startup migration idempotency
# --------------------------------------------------------------------
def test_sync_returns_users_without_plaintext_pin(s):
    r = s.get(f"{API}/sync")
    assert r.status_code == 200
    users = r.json()["users"]
    assert len(users) >= 3
    for u in users:
        assert "pin" not in u, f"Leaked pin on user {u.get('name')}: {u}"
        assert (u.get("pinHash") or "").startswith("$2"), f"Missing hash on {u.get('name')}"


def test_no_plaintext_pin_field_in_mongo():
    """Direct Mongo assertion — no user document should still carry a
    `pin` field after the startup migration."""
    async def _run():
        load_dotenv("/app/backend/.env")
        c = AsyncIOMotorClient(os.environ["MONGO_URL"])
        db = c[os.environ["DB_NAME"]]
        n = await db.users.count_documents({"pin": {"$exists": True}})
        c.close()
        return n

    assert asyncio.get_event_loop().run_until_complete(_run()) == 0


# --------------------------------------------------------------------
# 8) Forgot-PIN reset end-to-end (use a freshly created supervisor with
#    a known security answer so we do not depend on Giri's real answer).
# --------------------------------------------------------------------
def test_forgot_pin_flow_end_to_end(s):
    tag = uuid.uuid4().hex[:6]
    phone = f"93000{tag[:5]}"
    r = s.post(
        f"{API}/users",
        json={
            "name": f"TEST_i34_fgt_{tag}",
            "phone": phone,
            "pin": "1111",
            "role": "supervisor",
            "securityQuestion": "What is your mother's name?",
            "securityAnswer": "Biryani",
        },
    )
    assert r.status_code == 200, r.text
    uid = r.json()["id"]
    _CREATED_IDS.append(uid)

    # start
    rs = s.post(f"{API}/forgot-pin/start", json={"phone": phone})
    assert rs.status_code == 200, rs.text
    assert rs.json().get("question")

    # verify
    rv = s.post(f"{API}/forgot-pin/verify", json={"phone": phone, "answer": "biryani"})
    assert rv.status_code == 200, rv.text
    token = rv.json().get("resetToken")
    assert token

    # reset
    rr = s.post(f"{API}/forgot-pin/reset", json={"resetToken": token, "newPin": "9753"})
    assert rr.status_code == 200, rr.text

    # old pin fails, new pin succeeds
    assert s.post(f"{API}/signin", json={"phone": phone, "pin": "1111"}).status_code == 401
    ok = s.post(f"{API}/signin", json={"phone": phone, "pin": "9753"})
    assert ok.status_code == 200, ok.text
    assert "pin" not in ok.json()
    assert (ok.json().get("pinHash") or "").startswith("$2")

    s.delete(f"{API}/users/{uid}")
    _CREATED_IDS.remove(uid)


# --------------------------------------------------------------------
# 9) Bootstrap endpoint rejects when users exist
# --------------------------------------------------------------------
def test_bootstrap_rejects_when_users_exist(s):
    r = s.post(
        f"{API}/bootstrap",
        json={"name": "Should Not Persist", "phone": "0000000000", "pin": "1212"},
    )
    assert r.status_code == 400, r.text
    assert "already exist" in r.json().get("detail", "").lower()


# --------------------------------------------------------------------
# Module teardown safety net
# --------------------------------------------------------------------
def test_zzz_cleanup_created_users(s):
    for uid in list(_CREATED_IDS):
        s.delete(f"{API}/users/{uid}")
        _CREATED_IDS.remove(uid)
    assert not _CREATED_IDS

    # Sanity: Giri's PIN is still 2222 for future runs.
    r = s.post(f"{API}/signin", json={"phone": SUPERVISOR["phone"], "pin": SUPERVISOR["pin"]})
    assert r.status_code == 200, f"Supervisor Giri credentials broken: {r.text}"
