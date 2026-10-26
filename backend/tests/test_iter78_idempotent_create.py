# Iteration 78 — idempotent trip create (concurrent POST same id), trip/payment CRUD regression, DC assignment.
import os, time, uuid, concurrent.futures as cf
import pytest, requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
RAVI = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"
H = {"X-User-Id": RAVI, "Content-Type": "application/json"}
TWINS = "mvlxy911-bn785vg"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED = {"trips": [], "payments": []}


def _trip(tid, status="published"):
    now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
    return {"id": tid, "adminId": RAVI, "customerId": TWINS, "customerName": "Twins",
            "materialId": "mu6m85ux-tksulog", "materialName": "TEST78", "quantity": 1,
            "rate": 100, "amount": 100, "date": "2026-10-21T18:30:00.000Z",
            "status": status, "createdAt": now, "updatedAt": now, "notes": "TEST78"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for c, ids in CREATED.items():
        if ids:
            db[c].delete_many({"id": {"$in": ids}})


# Idempotent create: concurrent POST with same id → exactly 1 doc, same body
def test_concurrent_same_post_single_doc():
    tid = "TEST78-" + uuid.uuid4().hex[:10]
    CREATED["trips"].append(tid)
    body = _trip(tid)
    with cf.ThreadPoolExecutor(4) as ex:
        rs = list(ex.map(lambda _: requests.post(f"{BASE}/api/trips", json=body, headers=H), range(4)))
    codes = [r.status_code for r in rs]
    assert all(c in (200, 201) for c in codes), [(r.status_code, r.text[:200]) for r in rs]
    dcs = {r.json().get("dcNo") for r in rs}
    assert db.trips.count_documents({"id": tid}) == 1
    assert len(dcs) == 1, f"responses returned different dcNo: {dcs}"
    stored = db.trips.find_one({"id": tid})
    assert stored["dcNo"] in dcs


# Sequential replay returns the same stored doc
def test_sequential_replay_same_doc():
    tid = "TEST78-" + uuid.uuid4().hex[:10]
    CREATED["trips"].append(tid)
    r1 = requests.post(f"{BASE}/api/trips", json=_trip(tid), headers=H)
    r2 = requests.post(f"{BASE}/api/trips", json=_trip(tid), headers=H)
    assert r1.status_code in (200, 201) and r2.status_code in (200, 201)
    assert r1.json()["dcNo"] == r2.json()["dcNo"]
    assert r1.json()["dcNo"]
    assert db.trips.count_documents({"id": tid}) == 1


def test_unique_index_present():
    assert "uniq_id" in db.trips.index_information()


# Trip update/delete regression
def test_trip_update_and_delete():
    tid = "TEST78-" + uuid.uuid4().hex[:10]
    CREATED["trips"].append(tid)
    assert requests.post(f"{BASE}/api/trips", json=_trip(tid), headers=H).status_code in (200, 201)
    r = requests.patch(f"{BASE}/api/trips/{tid}", json={"date": "2026-10-19T18:30:00.000Z"}, headers=H)
    assert r.status_code == 200, r.text
    assert db.trips.find_one({"id": tid})["date"] == "2026-10-19T18:30:00.000Z"
    r = requests.delete(f"{BASE}/api/trips/{tid}", headers=H)
    assert r.status_code in (200, 204), r.text
    assert db.trips.find_one({"id": tid}).get("deleted") is True


def test_draft_no_dc():
    tid = "TEST78-" + uuid.uuid4().hex[:10]
    CREATED["trips"].append(tid)
    r = requests.post(f"{BASE}/api/trips", json=_trip(tid, "draft"), headers=H)
    assert r.status_code in (200, 201), r.text
    assert not r.json().get("dcNo")


# Payment serials: concurrent creates get unique receiptNo; same-id replay → 1 doc
def test_payment_serials_unique_and_idempotent():
    ids = ["TEST78P-" + uuid.uuid4().hex[:10] for _ in range(3)]
    CREATED["payments"].extend(ids)
    def mk(pid):
        return requests.post(f"{BASE}/api/payments", headers=H, json={
            "id": pid, "adminId": RAVI, "customerId": TWINS, "customerName": "Twins",
            "amount": 1, "date": "2026-10-21T18:30:00.000Z", "mode": "cash", "notes": "TEST78"})
    with cf.ThreadPoolExecutor(4) as ex:
        rs = list(ex.map(mk, ids + [ids[0]]))
    assert all(r.status_code in (200, 201) for r in rs), [r.text[:200] for r in rs]
    serials = [db.payments.find_one({"id": i})["receiptNo"] for i in ids]
    assert len(set(serials)) == 3, serials
    assert db.payments.count_documents({"id": ids[0]}) == 1
