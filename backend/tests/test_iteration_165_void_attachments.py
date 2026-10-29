# Iteration 165: retest VOID-invoice attachments guard + admin-only attachments rule (server.py _update)
import base64
import random
import uuid
import pytest
import requests
from test_iteration_164_invoice_attachments import API, PNG

PNG2 = "data:image/png;base64," + base64.b64encode(b"TEST165-second-attachment").decode()


def _signin(phone, pin, device=None):
    body = {"phone": phone, "pin": pin}
    if device:
        body["deviceId"] = device
    r = requests.post(f"{API}/signin", json=body, timeout=20)
    assert r.status_code == 200, r.text
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"H": {"Authorization": f"Bearer {d['sessionToken']}", "X-User-Id": uid}, "id": uid}


@pytest.fixture(scope="module")
def ravi():
    return _signin("9666505054", "2288")


@pytest.fixture(scope="module")
def sup(ravi):
    phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
    r = requests.post(f"{API}/users", headers=ravi["H"], json={
        "name": "TEST_Sup165", "phone": phone, "pin": "4455", "role": "supervisor",
        "createdBy": ravi["id"], "canAccessInvoices": True}, timeout=20)
    assert r.status_code in (200, 201), r.text
    sid = r.json()["id"]
    try:
        s = _signin(phone, "4455")
    except AssertionError as e:
        requests.delete(f"{API}/users/{sid}", headers=ravi["H"], timeout=20)
        pytest.skip(f"supervisor signin failed: {e}")
    yield s
    requests.delete(f"{API}/users/{sid}", headers=ravi["H"], timeout=20)


@pytest.fixture
def ids(ravi):
    out = []
    yield out
    for i in out:
        requests.delete(f"{API}/quotes/{i}", headers=ravi["H"], timeout=20)


def _get(u, qid):
    return next((q for q in requests.get(f"{API}/quotes", headers=u["H"], timeout=30).json() if q["id"] == qid), None)


def _mk(ravi, ids, void=False, **kw):
    qid = "test165-" + uuid.uuid4().hex[:8]
    b = {"id": qid, "adminId": ravi["id"], "number": "TEST_INV-165", "documentType": "invoice", "status": "sent",
         "date": "2026-01-15", "billToName": "TEST_Att165", "items": [{"name": "Sand", "qty": 1, "rate": 100}],
         "subTotal": 100, "total": 100}
    b.update(kw)
    ids.append(qid)
    assert requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20).status_code in (200, 201)
    if void:
        v = requests.patch(f"{API}/quotes/{qid}", headers=ravi["H"], timeout=20,
                           json={"voided": True, "voidReason": "TEST", "voidedAt": "2026-01-15T00:00:00Z"})
        assert v.status_code == 200, v.text
    return _get(ravi, qid)


class TestVoidAttachments:
    # VOID: full-record update with attachments added -> 200 + persisted
    def test_void_full_record_add(self, ravi, ids):
        full = _mk(ravi, ids, void=True)
        full["attachments"] = [PNG]
        r = requests.patch(f"{API}/quotes/{full['id']}", headers=ravi["H"], json=full, timeout=20)
        assert r.status_code == 200, r.text
        g = _get(ravi, full["id"])
        assert g["attachments"] == [PNG] and g["voided"] is True and g["total"] == 100

    # VOID: attachments-only patch add second, then remove all
    def test_void_attachments_only_add_remove(self, ravi, ids):
        q = _mk(ravi, ids, void=True, attachments=[PNG])
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=ravi["H"], json={"attachments": [PNG, PNG2]}, timeout=20)
        assert r.status_code == 200, r.text
        assert _get(ravi, q["id"])["attachments"] == [PNG, PNG2]
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=ravi["H"], json={"attachments": []}, timeout=20)
        assert r.status_code == 200, r.text
        assert _get(ravi, q["id"])["attachments"] == []

    # VOID: other field changes still 409 (and not persisted)
    @pytest.mark.parametrize("field,val", [("total", 999), ("billToName", "TEST_changed"), ("status", "paid")])
    def test_void_other_field_409(self, ravi, ids, field, val):
        full = _mk(ravi, ids, void=True)
        full[field] = val
        full["attachments"] = [PNG]
        r = requests.patch(f"{API}/quotes/{full['id']}", headers=ravi["H"], json=full, timeout=20)
        assert r.status_code == 409, r.text
        g = _get(ravi, full["id"])
        assert g[field] != val and not g.get("attachments")

    # VOID: un-void attempt still 409
    def test_void_unvoid_409(self, ravi, ids):
        q = _mk(ravi, ids, void=True)
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=ravi["H"], json={"voided": False}, timeout=20)
        assert r.status_code == 409, r.text


class TestAttachmentsAdminOnly:
    # supervisor changing attachments (non-void) -> 403
    def test_sup_change_attachments_403(self, ravi, sup, ids):
        q = _mk(ravi, ids)
        s_view = _get(sup, q["id"])
        if s_view is None:
            pytest.skip("supervisor cannot see Ravi's quotes")
        s_view["attachments"] = [PNG]
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=sup["H"], json=s_view, timeout=20)
        assert r.status_code == 403, r.text
        assert not _get(ravi, q["id"]).get("attachments")

    # supervisor full-record update with unchanged attachments -> OK
    def test_sup_unchanged_attachments_ok(self, ravi, sup, ids):
        q = _mk(ravi, ids, attachments=[PNG])
        s_view = _get(sup, q["id"])
        if s_view is None:
            pytest.skip("supervisor cannot see Ravi's quotes")
        s_view["billToName"] = "TEST_SupEdit"
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=sup["H"], json=s_view, timeout=20)
        assert r.status_code == 200, r.text
        g = _get(ravi, q["id"])
        assert g["billToName"] == "TEST_SupEdit" and g["attachments"] == [PNG]

    # supervisor update w/o attachments key -> OK, attachments kept
    def test_sup_no_attachments_key_ok(self, ravi, sup, ids):
        q = _mk(ravi, ids, attachments=[PNG])
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=sup["H"], json={"billToName": "TEST_Sup2"}, timeout=20)
        assert r.status_code == 200, r.text
        assert _get(ravi, q["id"])["attachments"] == [PNG]

    # supervisor on VOID invoice attachments -> refused (403 or 409)
    def test_sup_void_attachments_refused(self, ravi, sup, ids):
        q = _mk(ravi, ids, void=True)
        r = requests.patch(f"{API}/quotes/{q['id']}", headers=sup["H"], json={"attachments": [PNG]}, timeout=20)
        assert r.status_code in (403, 409), r.text
        assert not _get(ravi, q["id"]).get("attachments")
