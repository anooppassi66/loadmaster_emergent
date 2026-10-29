# Iteration 164: POD / Bill Attachments on invoices — Quote.attachments via CRUD + /sync
import base64
import os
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

# 1x1 PNG data URL
PNG = "data:image/png;base64," + base64.b64encode(bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360f8cfc0f01f0005000201e3e7"
    "a1a50000000049454e44ae426082")).decode()


@pytest.fixture(scope="module")
def ravi():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20)
    assert r.status_code == 200, r.text
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"H": {"Authorization": f"Bearer {d['sessionToken']}", "X-User-Id": uid}, "id": uid}


def _body(ravi, status="sent", **kw):
    qid = "test164-" + uuid.uuid4().hex[:8]
    b = {"id": qid, "adminId": ravi["id"], "number": "TEST_INV-164", "documentType": "invoice",
         "status": status, "date": "2026-01-15", "billToName": "TEST_Att",
         "items": [{"name": "Sand", "qty": 1, "rate": 100}], "subTotal": 100, "total": 100}
    b.update(kw)
    return b


def _get(ravi, qid):
    return next((q for q in requests.get(f"{API}/quotes", headers=ravi["H"], timeout=30).json()
                 if q["id"] == qid), None)


@pytest.fixture
def cleanup(ravi):
    ids = []
    yield ids
    for i in ids:
        requests.delete(f"{API}/quotes/{i}", headers=ravi["H"], timeout=20)


class TestQuoteAttachments:
    # create with attachments -> persisted
    def test_create_with_attachments(self, ravi, cleanup):
        b = _body(ravi, attachments=[PNG, PNG])
        cleanup.append(b["id"])
        r = requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20)
        assert r.status_code in (200, 201), r.text
        assert r.json().get("attachments") == [PNG, PNG]
        assert _get(ravi, b["id"])["attachments"] == [PNG, PNG]

    # create without attachments -> field absent / null (backward compatible)
    def test_create_without_attachments(self, ravi, cleanup):
        b = _body(ravi)
        cleanup.append(b["id"])
        r = requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20)
        assert r.status_code in (200, 201), r.text
        assert not _get(ravi, b["id"]).get("attachments")

    # patch (full record, like frontend saveQuote) on sent invoice -> add then remove
    @pytest.mark.parametrize("status", ["draft", "sent", "paid"])
    def test_patch_add_remove(self, ravi, cleanup, status):
        b = _body(ravi, status=status)
        cleanup.append(b["id"])
        assert requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20).status_code in (200, 201)
        full = _get(ravi, b["id"])
        full["attachments"] = [PNG]
        r = requests.patch(f"{API}/quotes/{b['id']}", headers=ravi["H"], json=full, timeout=20)
        assert r.status_code == 200, r.text
        assert _get(ravi, b["id"])["attachments"] == [PNG]
        full["attachments"] = []
        r = requests.patch(f"{API}/quotes/{b['id']}", headers=ravi["H"], json=full, timeout=20)
        assert r.status_code == 200, r.text
        assert _get(ravi, b["id"])["attachments"] == []

    # attachments visible in /sync payload
    def test_sync_includes_attachments(self, ravi, cleanup):
        b = _body(ravi, attachments=[PNG])
        cleanup.append(b["id"])
        assert requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20).status_code in (200, 201)
        r = requests.get(f"{API}/sync", headers=ravi["H"], timeout=60)
        assert r.status_code == 200, r.text
        q = next((x for x in r.json().get("quotes", []) if x["id"] == b["id"]), None)
        assert q is not None and q.get("attachments") == [PNG]

    # VOID invoice: frontend sends the FULL record on attachment change -> backend guard
    def test_void_invoice_attachment_patch(self, ravi, cleanup):
        b = _body(ravi)
        cleanup.append(b["id"])
        assert requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=20).status_code in (200, 201)
        v = requests.patch(f"{API}/quotes/{b['id']}", headers=ravi["H"], timeout=20,
                           json={"voided": True, "voidReason": "TEST", "voidedAt": "2026-01-15T00:00:00Z"})
        assert v.status_code == 200, v.text
        full = _get(ravi, b["id"])
        assert full.get("voided") is True
        full["attachments"] = [PNG]
        r = requests.patch(f"{API}/quotes/{b['id']}", headers=ravi["H"], json=full, timeout=20)
        print("VOID full-record patch:", r.status_code, r.text[:200])
        r2 = requests.patch(f"{API}/quotes/{b['id']}", headers=ravi["H"], json={"attachments": [PNG]}, timeout=20)
        print("VOID attachments-only patch:", r2.status_code, r2.text[:200])
        # Feature says attachments can be added "anytime" (void menu exposes it)
        assert r.status_code == 200, f"VOID invoice attachment save rejected: {r.status_code} {r.text}"

    # large photo (~1.5MB data URL) accepted
    def test_large_attachment(self, ravi, cleanup):
        big = "data:image/jpeg;base64," + base64.b64encode(os.urandom(1_100_000)).decode()
        b = _body(ravi, attachments=[big])
        cleanup.append(b["id"])
        r = requests.post(f"{API}/quotes", headers=ravi["H"], json=b, timeout=60)
        assert r.status_code in (200, 201), r.status_code
        assert len(_get(ravi, b["id"])["attachments"][0]) == len(big)
