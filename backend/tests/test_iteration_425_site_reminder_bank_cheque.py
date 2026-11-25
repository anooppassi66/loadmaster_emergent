# Iter 425: Site reminder (reminderAt/reminderNote) + BankAccount cheque (chequePhoto/chequeNote, accountType) persistence
import os
import random
import pytest
import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
PNG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="


@pytest.fixture(scope="module")
def H():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    if r.status_code != 200:
        pytest.skip("login failed")
    d = r.json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


# Sites: reminder fields
class TestSiteReminder:
    sid = None

    def test_create_with_reminder(self, H):
        r = requests.post(f"{API}/sites", json={"name": "TEST_Site425", "reminderAt": "2026-12-02T04:30:00.000Z",
                                                "reminderNote": "Call builder"}, headers=H)
        assert r.status_code in (200, 201), r.text
        d = r.json()
        assert d["reminderAt"] == "2026-12-02T04:30:00.000Z" and d["reminderNote"] == "Call builder"
        TestSiteReminder.sid = d["id"]

    def test_get_persists(self, H):
        s = next(x for x in requests.get(f"{API}/sites", headers=H).json() if x["id"] == TestSiteReminder.sid)
        assert s["reminderAt"] == "2026-12-02T04:30:00.000Z" and s["reminderNote"] == "Call builder"
        assert "_id" not in s

    def test_clear_reminder(self, H):
        r = requests.patch(f"{API}/sites/{TestSiteReminder.sid}", json={"reminderAt": None, "reminderNote": ""}, headers=H)
        assert r.status_code == 200, r.text
        s = next(x for x in requests.get(f"{API}/sites", headers=H).json() if x["id"] == TestSiteReminder.sid)
        assert s.get("reminderAt") in (None, "") and s.get("reminderNote") == ""

    def test_cleanup(self, H):
        r = requests.delete(f"{API}/sites/{TestSiteReminder.sid}", headers=H)
        assert r.status_code in (200, 204)


# Bank accounts: cheque fields + accountType
class TestBankCheque:
    bid = None
    acc = "9" + str(random.randint(10**10, 10**11 - 1))

    def test_create_with_cheque(self, H):
        r = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_SBI", "accountNumber": self.acc, "accountType": "Current",
                                                        "chequePhoto": PNG, "chequeNote": "Cheque book 101-150", "isPrimary": False}, headers=H)
        assert r.status_code in (200, 201), r.text
        d = r.json()
        assert d["chequePhoto"] == PNG and d["chequeNote"] == "Cheque book 101-150" and d["accountType"] == "Current"
        TestBankCheque.bid = d["id"]

    def test_get_persists(self, H):
        b = next(x for x in requests.get(f"{API}/bank_accounts", headers=H).json() if x["id"] == TestBankCheque.bid)
        assert b["chequePhoto"] == PNG and b["chequeNote"] == "Cheque book 101-150" and b["accountType"] == "Current"

    def test_patch_cheque(self, H):
        r = requests.patch(f"{API}/bank_accounts/{TestBankCheque.bid}", json={"chequePhoto": None, "chequeNote": "x", "accountType": "Savings"}, headers=H)
        assert r.status_code == 200, r.text
        b = next(x for x in requests.get(f"{API}/bank_accounts", headers=H).json() if x["id"] == TestBankCheque.bid)
        assert b.get("chequePhoto") in (None, "") and b["chequeNote"] == "x" and b["accountType"] == "Savings"

    def test_large_photo(self, H):
        # ~300KB data URL (compressed photo size) must be accepted
        big = "data:image/jpeg;base64," + "A" * 300_000
        r = requests.patch(f"{API}/bank_accounts/{TestBankCheque.bid}", json={"chequePhoto": big}, headers=H)
        assert r.status_code == 200, r.text[:200]

    def test_cleanup(self, H):
        r = requests.delete(f"{API}/bank_accounts/{TestBankCheque.bid}", headers=H)
        assert r.status_code in (200, 204)
