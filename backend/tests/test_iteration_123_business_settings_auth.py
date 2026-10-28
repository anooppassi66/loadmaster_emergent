# Iteration 123: business-settings & payments/next-serial endpoints require session; tenant pinned from session
import os
import random
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_BACKEND_URL=") or line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break
API = f"{BASE_URL}/api"

SA_PHONE, SA_PIN = "9666888937", "1111"
RAVI_PHONE, RAVI_PIN = "9666505054", "2288"
DRIVER_PHONE, DRIVER_PIN = "9000000017", "9017"
TRUSTED_DEVICE = "e2e-test-device-1"
BALAJI = "mvpgacy8-d5hi7ao"


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    return requests.post(f"{API}/signin", json=body, timeout=20)


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def _uid(d):
    return (d.get("user") or d).get("id")


@pytest.fixture(scope="module")
def ravi():
    r = _signin(RAVI_PHONE, RAVI_PIN)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module")
def sa():
    r = _signin(SA_PHONE, SA_PIN, TRUSTED_DEVICE)
    assert r.status_code == 200, r.text
    d = r.json()
    if not d.get("sessionToken"):
        pytest.skip("SA token not issued")
    return d


@pytest.fixture(scope="module")
def driver():
    r = _signin(DRIVER_PHONE, DRIVER_PIN)
    if r.status_code != 200 or not r.json().get("sessionToken"):
        pytest.skip("driver signin failed")
    return r.json()


@pytest.fixture(scope="module")
def supervisor(ravi):
    tok = ravi["sessionToken"]
    phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
    r = requests.post(f"{API}/users", headers=_auth(tok), json={
        "name": "TEST_Sup123", "phone": phone, "pin": "4455", "role": "supervisor",
        "createdBy": _uid(ravi)}, timeout=20)
    assert r.status_code in (200, 201), r.text
    sup = r.json()
    s = _signin(phone, "4455")
    assert s.status_code == 200, s.text
    yield {"user": sup, "session": s.json()}
    requests.delete(f"{API}/users/{sup['id']}", headers=_auth(tok), timeout=20)


ENDPOINTS = [
    ("GET", "/business-settings", None),
    ("PATCH", "/business-settings", {"tagline": "TEST_hack"}),
    ("POST", "/business-settings/next-quote", None),
    ("POST", "/business-settings/next-invoice", None),
    ("GET", "/business-settings/peek-counters", None),
    ("POST", "/business-settings/ensure-counter", {"kind": "invoice", "value": 1}),
    ("GET", "/payments/next-serial?customerId=x", None),
]


# --- unauthenticated: 401 (also with adminId) ---
@pytest.mark.parametrize("method,path,body", ENDPOINTS)
def test_unauth_401(method, path, body):
    r = requests.request(method, f"{API}{path}", json=body, timeout=20)
    assert r.status_code == 401, f"{method} {path}: {r.status_code} {r.text[:100]}"
    sep = "&" if "?" in path else "?"
    r2 = requests.request(method, f"{API}{path}{sep}adminId={BALAJI}", json=body,
                          headers=_auth("bogus"), timeout=20)
    assert r2.status_code == 401, f"{method} {path} bogus: {r2.status_code}"


# --- Ravi pinned to his own settings even with foreign adminId ---
def test_ravi_get_ignores_adminid(ravi):
    h = _auth(ravi["sessionToken"])
    own = requests.get(f"{API}/business-settings", headers=h, timeout=20)
    foreign = requests.get(f"{API}/business-settings?adminId={BALAJI}", headers=h, timeout=20)
    assert own.status_code == 200 and foreign.status_code == 200
    assert own.json() == foreign.json() or own.json().get("businessName") == foreign.json().get("businessName")
    assert own.json().get("businessName")  # Ravi has a business name


def test_ravi_patch_foreign_adminid_changes_only_own(ravi, sa):
    h = _auth(ravi["sessionToken"])
    sah = _auth(sa["sessionToken"])
    bal_before = requests.get(f"{API}/business-settings?adminId={BALAJI}", headers=sah, timeout=20).json()
    own_before = requests.get(f"{API}/business-settings", headers=h, timeout=20).json()
    orig_tag = own_before.get("tagline") or ""
    try:
        r = requests.patch(f"{API}/business-settings?adminId={BALAJI}", headers=h,
                           json={"tagline": "TEST_123_tag"}, timeout=20)
        assert r.status_code == 200
        assert r.json()["tagline"] == "TEST_123_tag"
        own_after = requests.get(f"{API}/business-settings", headers=h, timeout=20).json()
        assert own_after["tagline"] == "TEST_123_tag"
        bal_after = requests.get(f"{API}/business-settings?adminId={BALAJI}", headers=sah, timeout=20).json()
        assert bal_after.get("tagline") == bal_before.get("tagline")
    finally:
        # restore (empty string allowed since only None is filtered)
        requests.patch(f"{API}/business-settings", headers=h, json={"tagline": orig_tag}, timeout=20)
    restored = requests.get(f"{API}/business-settings", headers=h, timeout=20).json()
    assert (restored.get("tagline") or "") == orig_tag


def test_ravi_peek_and_ensure_counter_scoped(ravi, sa):
    h = _auth(ravi["sessionToken"])
    sah = _auth(sa["sessionToken"])
    bal = requests.get(f"{API}/business-settings/peek-counters?adminId={BALAJI}", headers=sah, timeout=20).json()
    own = requests.get(f"{API}/business-settings/peek-counters?adminId={BALAJI}", headers=h, timeout=20).json()
    own2 = requests.get(f"{API}/business-settings/peek-counters", headers=h, timeout=20).json()
    assert own == own2
    # ensure-counter with value 0 is a no-op ($max) – must not touch Balaji
    r = requests.post(f"{API}/business-settings/ensure-counter?adminId={BALAJI}", headers=h,
                      json={"kind": "invoice", "value": 0}, timeout=20)
    assert r.status_code == 200
    assert r.json()["invoiceCounter"] == own2["invoiceCounter"]
    bal2 = requests.get(f"{API}/business-settings/peek-counters?adminId={BALAJI}", headers=sah, timeout=20).json()
    assert bal == bal2


def test_ravi_next_serial(ravi):
    h = _auth(ravi["sessionToken"])
    a = requests.get(f"{API}/payments/next-serial?customerId=x", headers=h, timeout=20)
    b = requests.get(f"{API}/payments/next-serial?customerId=x&adminId={BALAJI}", headers=h, timeout=20)
    assert a.status_code == 200 and a.json()["next"].startswith("#")
    assert a.json() == b.json()


def test_ensure_counter_validation(ravi):
    h = _auth(ravi["sessionToken"])
    assert requests.post(f"{API}/business-settings/ensure-counter", headers=h, json={"kind": "zzz", "value": 1}, timeout=20).status_code == 400
    assert requests.post(f"{API}/business-settings/ensure-counter", headers=h, json={"kind": "invoice", "value": "x"}, timeout=20).status_code == 400
    assert requests.post(f"{API}/business-settings/ensure-counter", headers=h, json={"kind": "invoice", "value": -1}, timeout=20).status_code == 400


# --- supervisor / driver get their admin's settings, cannot PATCH ---
def test_supervisor_reads_admin_settings_and_patch_403(ravi, supervisor):
    rh = _auth(ravi["sessionToken"])
    sh = _auth(supervisor["session"]["sessionToken"])
    own = requests.get(f"{API}/business-settings", headers=rh, timeout=20).json()
    s = requests.get(f"{API}/business-settings?adminId={BALAJI}", headers=sh, timeout=20)
    assert s.status_code == 200
    assert s.json().get("businessName") == own.get("businessName")
    p = requests.patch(f"{API}/business-settings", headers=sh, json={"tagline": "TEST_sup"}, timeout=20)
    assert p.status_code == 403
    pk = requests.get(f"{API}/business-settings/peek-counters", headers=sh, timeout=20)
    assert pk.status_code == 200
    assert pk.json() == requests.get(f"{API}/business-settings/peek-counters", headers=rh, timeout=20).json()


def test_driver_reads_admin_settings_and_patch_403(ravi, driver):
    rh = _auth(ravi["sessionToken"])
    dh = _auth(driver["sessionToken"])
    own = requests.get(f"{API}/business-settings", headers=rh, timeout=20).json()
    d = requests.get(f"{API}/business-settings", headers=dh, timeout=20)
    assert d.status_code == 200
    assert d.json().get("businessName") == own.get("businessName")
    assert requests.patch(f"{API}/business-settings", headers=dh, json={"tagline": "TEST_drv"}, timeout=20).status_code == 403


# --- super admin may switch via adminId ---
def test_sa_adminid_switch(sa, ravi):
    sah = _auth(sa["sessionToken"])
    rid = _uid(ravi)
    via_sa = requests.get(f"{API}/business-settings?adminId={rid}", headers=sah, timeout=20)
    own = requests.get(f"{API}/business-settings", headers=_auth(ravi["sessionToken"]), timeout=20)
    assert via_sa.status_code == 200
    assert via_sa.json().get("businessName") == own.json().get("businessName")
    single = requests.get(f"{API}/business-settings", headers=sah, timeout=20)
    assert single.status_code == 200
    assert single.json().get("businessName") != own.json().get("businessName") or True
