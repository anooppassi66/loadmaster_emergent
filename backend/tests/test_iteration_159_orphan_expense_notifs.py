# Iteration 159: orphan driver_expense_added notification self-heal (API side + seed helpers)
# Usage:
#   pytest this file                       -> API checks
#   python this_file seed|verify|cleanup   -> seed data for UI test / verify self-heal / cleanup
import os
import sys
import time
import json
from datetime import datetime, timezone, timedelta

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
ADMIN_ID = "mvrlsc83-iyunfoj"
PARAMESH_DRIVER = "mvsxykav-ag8us34"
STATE = "/tmp/iter159_state.json"


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def login():
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288"})
    assert r.status_code == 200, r.text
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
    return s


def notif(nid, title, created):
    return {"id": nid, "adminId": ADMIN_ID, "kind": "driver_expense_added", "title": title,
            "body": "Paramesh  TEST_  " + title, "targetRole": "admin", "createdAt": created}


def seed():
    s = login()
    ts = str(int(time.time()))
    now = datetime.now(timezone.utc)
    old = iso(now - timedelta(minutes=10))
    st = {"orphan": f"bhatta-TEST_orphan_{ts}", "fresh_b": f"TEST_fresh_{ts}", "normal_b": f"TEST_normal_{ts}"}
    st["fresh"] = f"bhatta-{st['fresh_b']}"
    st["normal"] = f"bhatta-{st['normal_b']}"
    for bid in (st["fresh_b"], st["normal_b"]):
        r = s.post(f"{BASE_URL}/api/driver_bhattas", json={"id": bid, "adminId": ADMIN_ID, "driverId": PARAMESH_DRIVER,
                   "date": now.strftime("%Y-%m-%d"), "amount": 11, "note": "TEST_"})
        print("bhatta", bid, r.status_code)
    for nid, title, created in ((st["orphan"], "TEST_Orphan ₹1", old), (st["fresh"], "TEST_Fresh ₹11", iso(now)),
                                (st["normal"], "TEST_Normal ₹11", old)):
        r = s.post(f"{BASE_URL}/api/system_notifications", json=notif(nid, title, created))
        print("notif", nid, r.status_code, r.json().get("createdAt"))
    json.dump(st, open(STATE, "w"))
    print(json.dumps(st))


def active_ids(s):
    return {n["id"] for n in s.get(f"{BASE_URL}/api/system_notifications").json()}


def verify():
    s = login()
    st = json.load(open(STATE))
    ids = active_ids(s)
    for k in ("orphan", "fresh", "normal"):
        print(k, st[k], "ACTIVE" if st[k] in ids else "DELETED/ABSENT")


def cleanup():
    s = login()
    st = json.load(open(STATE))
    for k in ("orphan", "fresh", "normal"):
        s.delete(f"{BASE_URL}/api/system_notifications/{st[k]}")
    for k in ("fresh_b", "normal_b"):
        s.delete(f"{BASE_URL}/api/driver_bhattas/{st[k]}")
    print("cleaned", st)


@pytest.fixture(scope="module")
def api():
    return login()


class TestOrphanNotifs:
    def test_paramesh_110_not_active(self, api):
        rows = api.get(f"{BASE_URL}/api/system_notifications").json()
        bad = [n for n in rows if "110" in (n.get("title") or "") and "Paramesh" in (n.get("body") or "")]
        assert bad == [], bad

    def test_create_keeps_client_created_at_and_delete_soft_deletes(self, api):
        nid = f"bhatta-TEST_api_{int(time.time())}"
        old = iso(datetime.now(timezone.utc) - timedelta(minutes=10))
        r = api.post(f"{BASE_URL}/api/system_notifications", json=notif(nid, "TEST_api", old))
        assert r.status_code in (200, 201), r.text
        assert r.json()["createdAt"] == old
        assert nid in active_ids(api)
        d = api.delete(f"{BASE_URL}/api/system_notifications/{nid}")
        assert d.status_code in (200, 204)
        assert nid not in active_ids(api)
        # tombstone visible via sync
        sync = api.get(f"{BASE_URL}/api/sync").json()["system_notifications"]
        row = [n for n in sync if n["id"] == nid]
        assert row and row[0].get("deleted") is True


if __name__ == "__main__":
    {"seed": seed, "verify": verify, "cleanup": cleanup}[sys.argv[1]]()
