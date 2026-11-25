# Iter 425: bank_accounts server-side dedupe (409 on same accountNumber, same tenant)
import os, uuid, pytest, requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
NUM = "TEST" + uuid.uuid4().hex[:10]


def _login(phone, pin):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip(f"login failed {phone}: {r.status_code}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken")
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def ravi():
    return _login("9666505054", "2288")


@pytest.fixture(scope="module")
def task_admin():
    return _login("6363636363", "2288")


@pytest.fixture(scope="module")
def created():
    ids = []
    yield ids
    for h, bid in ids:
        requests.delete(f"{API}/bank_accounts/{bid}", headers=h)


def _body(**kw):
    b = {"bankName": "TEST_Dedupe", "accountNumber": NUM, "holderName": "TEST_H", "ifsc": "HDFC0000001", "isPrimary": False}
    b.update(kw)
    return b


class TestBankDedupe:
    def test_first_post_with_id_ok(self, ravi, created):
        bid = "TEST_" + uuid.uuid4().hex[:8]
        r = requests.post(f"{API}/bank_accounts", json=_body(id=bid), headers=ravi)
        assert r.status_code == 200, r.text
        created.append((ravi, r.json()["id"]))
        assert r.json()["accountNumber"] == NUM

    def test_second_post_with_new_id_409(self, ravi, created):
        bid = "TEST_" + uuid.uuid4().hex[:8]
        r = requests.post(f"{API}/bank_accounts", json=_body(id=bid), headers=ravi)
        if r.status_code == 200:
            created.append((ravi, r.json()["id"]))
        assert r.status_code == 409, r.text
        assert "already saved" in r.json().get("detail", "")

    def test_second_post_without_id_409(self, ravi, created):
        r = requests.post(f"{API}/bank_accounts", json=_body(), headers=ravi)
        if r.status_code == 200:
            created.append((ravi, r.json()["id"]))
        assert r.status_code == 409, f"POST without id not deduped: {r.status_code} {r.text[:200]}"

    def test_resave_same_id_allowed(self, ravi, created):
        bid = created[0][1]
        r = requests.post(f"{API}/bank_accounts", json=_body(id=bid, holderName="TEST_H2"), headers=ravi)
        assert r.status_code == 200, r.text

    def test_patch_other_row_to_dup_number_409(self, ravi, created):
        r = requests.post(f"{API}/bank_accounts", json=_body(id="TEST_" + uuid.uuid4().hex[:8], accountNumber=NUM + "9"), headers=ravi)
        assert r.status_code == 200, r.text
        bid = r.json()["id"]
        created.append((ravi, bid))
        p = requests.patch(f"{API}/bank_accounts/{bid}", json={"accountNumber": NUM}, headers=ravi)
        assert p.status_code == 409, p.text
        # Patch of non-number field on same row still OK
        p2 = requests.patch(f"{API}/bank_accounts/{bid}", json={"branch": "TEST_BR"}, headers=ravi)
        assert p2.status_code == 200, p2.text

    def test_other_admin_same_number_allowed(self, task_admin, created):
        r = requests.post(f"{API}/bank_accounts", json=_body(id="TEST_" + uuid.uuid4().hex[:8]), headers=task_admin)
        assert r.status_code == 200, r.text
        created.append((task_admin, r.json()["id"]))

    def test_ravi_server_has_single_row_for_number(self, ravi):
        rows = requests.get(f"{API}/bank_accounts", headers=ravi).json()
        assert len([b for b in rows if b.get("accountNumber") == NUM]) == 1

    def test_deleted_number_can_be_readded(self, ravi, created):
        bid = created[0][1]
        assert requests.delete(f"{API}/bank_accounts/{bid}", headers=ravi).status_code == 200
        r = requests.post(f"{API}/bank_accounts", json=_body(id="TEST_" + uuid.uuid4().hex[:8]), headers=ravi)
        assert r.status_code == 200, r.text
        created.append((ravi, r.json()["id"]))
