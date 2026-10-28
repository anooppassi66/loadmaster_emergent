# Iteration 127: Void GST Invoice — backend _update guard (409 on edits of VOID invoice, 403 supervisor void)
import os
import random
import uuid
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
RAKY = "mvrhkqbz-emnml7k"


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def _get_quote(H, qid):
    return next((q for q in requests.get(f"{API}/quotes", headers=H, timeout=20).json() if q["id"] == qid), None)


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20)
    assert r.status_code == 200, r.text
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"H": {**_auth(d["sessionToken"]), "X-User-Id": uid}, "id": uid}


@pytest.fixture(scope="module")
def sup(ravi):
    phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
    r = requests.post(f"{API}/users", headers=ravi["H"], json={
        "name": "TEST_Sup127", "phone": phone, "pin": "4455", "role": "supervisor",
        "createdBy": ravi["id"]}, timeout=20)
    assert r.status_code in (200, 201), r.text
    u = r.json()
    s = requests.post(f"{API}/signin", json={"phone": phone, "pin": "4455"}, timeout=20)
    assert s.status_code == 200, s.text
    tok = s.json()["sessionToken"]
    # frontend (src/api.ts) sends Bearer + X-User-Id; "Hb" = Bearer only
    yield {"H": {**_auth(tok), "X-User-Id": u["id"]}, "Hb": _auth(tok)}
    requests.delete(f"{API}/users/{u['id']}", headers=ravi["H"], timeout=20)


@pytest.fixture(scope="module")
def inv(ravi):
    qid = "test127-" + uuid.uuid4().hex[:8]
    body = {"id": qid, "adminId": ravi["id"], "number": "TEST_INV-127", "documentType": "invoice",
            "status": "sent", "date": "2026-01-15", "customerId": RAKY, "billToName": "Raky",
            "billToGstin": "NVVVVVBBVBBBBBH",
            "items": [{"name": "Sand", "hsn": "2505", "qty": 2, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5},
                      {"name": "Metal", "hsn": "2517", "qty": 1, "rate": 500, "cgstPct": 2.5, "sgstPct": 2.5}],
            "subTotal": 2500, "cgstAmount": 62.5, "sgstAmount": 62.5, "total": 2625, "notes": "TEST_127"}
    r = requests.post(f"{API}/quotes", headers=ravi["H"], json=body, timeout=20)
    assert r.status_code in (200, 201), r.text
    yield qid
    requests.delete(f"{API}/quotes/{qid}", headers=ravi["H"], timeout=20)


# --- non-void invoice is editable ---
def test_edit_active_invoice_ok(ravi, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json={"notes": "TEST_127 edited"}, timeout=20)
    assert r.status_code == 200, r.text
    assert _get_quote(ravi["H"], inv)["notes"] == "TEST_127 edited"


# --- supervisor can't void with Bearer token alone (actor derived from X-User-Id only) ---
def test_supervisor_void_bearer_only_403(sup, ravi, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=sup["Hb"], json={"voided": True, "voidReason": "dup"}, timeout=20)
    if r.status_code == 200:
        requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json={"voided": False}, timeout=20)
    assert r.status_code == 403, f"Bearer-only supervisor void: {r.status_code}"


# --- supervisor can't void ---
def test_supervisor_void_403(sup, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=sup["H"], json={"voided": True, "voidReason": "dup"}, timeout=20)
    assert r.status_code == 403, f"{r.status_code} {r.text}"


# --- admin voids; record preserved ---
def test_admin_void_persists(ravi, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json={
        "voided": True, "voidReason": "Duplicate invoice", "voidedAt": "2026-01-16T10:00:00Z",
        "voidedBy": ravi["id"]}, timeout=20)
    assert r.status_code == 200, r.text
    q = _get_quote(ravi["H"], inv)
    assert q["voided"] is True and q["voidReason"] == "Duplicate invoice"
    assert q["number"] == "TEST_INV-127" and q["date"] == "2026-01-15"
    assert q["customerId"] == RAKY and q["cgstAmount"] == 62.5 and len(q["items"]) == 2


# --- frozen: other-field edits → 409 ---
@pytest.mark.parametrize("patch", [{"notes": "x"}, {"status": "paid"}, {"total": 0},
                                   {"voided": True, "items": []}])
def test_void_invoice_edit_409(ravi, inv, patch):
    r = requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json=patch, timeout=20)
    assert r.status_code == 409, f"{patch}: {r.status_code} {r.text}"
    q = _get_quote(ravi["H"], inv)
    assert q["status"] == "sent" and q["total"] == 2625


def test_supervisor_patch_voided_on_void_403(sup, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=sup["H"], json={"voided": True}, timeout=20)
    assert r.status_code == 403, f"{r.status_code} {r.text}"


# --- informational: can a VOID be reverted via voided:false? (allowed key set) ---
def test_unvoid_is_blocked(ravi, inv):
    r = requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json={"voided": False}, timeout=20)
    q = _get_quote(ravi["H"], inv)
    if r.status_code == 200 and not q.get("voided"):
        # restore void state for the remaining tests, then flag
        requests.patch(f"{API}/quotes/{inv}", headers=ravi["H"], json={"voided": True}, timeout=20)
        pytest.fail("VOID invoice can be un-voided via PATCH {voided:false} (200)")


# --- delete still allowed on a void invoice ---
def test_delete_void_invoice(ravi, inv):
    r = requests.delete(f"{API}/quotes/{inv}", headers=ravi["H"], timeout=20)
    assert r.status_code in (200, 204), r.text
    assert _get_quote(ravi["H"], inv) is None
