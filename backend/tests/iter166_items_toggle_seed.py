# Iteration 166 seed: TEST_ customer + sent GST invoices with 2 / 3 / 5 items (customer-ledger "View Items" toggle)
# usage: python iter166_items_toggle_seed.py seed | cleanup
import json, os, sys, uuid
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
STATE = "/tmp/iter166_seed.json"

ITEMS = {
    "two": [{"name": "TEST Sand", "qty": 2, "rate": 500, "gstRate": 5}, {"name": "TEST Gravel", "qty": 3, "rate": 400, "gstRate": 5}],
    "three": [
        {"name": "TEST M-Sand Fine", "qty": 10, "rate": 1200, "gstRate": 5},
        {"name": "TEST 20mm Jelly Aggregate", "qty": 2.5, "rate": 800, "gstRate": 5},
        {"name": "TEST Dust", "qty": 4, "rate": 350, "gstRate": 5},
    ],
    "five": [
        {"name": "TEST Very Long Material Name For Wrapping Check Premium Washed River Sand Grade A", "qty": 12, "rate": 1500, "gstRate": 18},
        {"name": "TEST 40mm Jelly", "qty": 6, "rate": 900, "gstRate": 18},
        {"name": "TEST Red Bricks", "qty": 1000, "rate": 8, "gstRate": 18},
        {"name": "TEST Cement Bags", "qty": 50, "rate": 420, "gstRate": 18},
        {"name": "TEST Boulders", "qty": 3, "rate": 2100, "gstRate": 18},
    ],
}


def login():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"Authorization": f"Bearer {d['sessionToken']}"}, uid, d["sessionToken"], d.get("user") or d


def seed():
    H, uid, tok, user = login()
    cid = "test166c-" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/customers", headers=H, json={"id": cid, "adminId": uid, "name": "TEST_ItemsToggleCust", "phone": "9000016601"}, timeout=20)
    print("customer", r.status_code, r.text[:120])
    invs = {}
    for i, (k, items) in enumerate(ITEMS.items()):
        qid = f"test166{k}-" + uuid.uuid4().hex[:6]
        sub = sum(it["qty"] * it["rate"] for it in items)
        gst = sum(it["qty"] * it["rate"] * it["gstRate"] / 100 for it in items)
        body = {"id": qid, "adminId": uid, "number": f"INV-9166{i}", "documentType": "invoice", "status": "sent",
                "date": "2026-01-1" + str(i + 5), "customerId": cid, "billToName": "TEST_ItemsToggleCust",
                "items": items, "subTotal": sub, "taxTotal": gst, "total": sub + gst}
        r = requests.post(f"{API}/quotes", headers=H, json=body, timeout=20)
        print("inv", k, r.status_code, r.text[:100])
        invs[k] = qid
    st = {"cid": cid, "invs": invs, "token": tok, "user": user}
    json.dump(st, open(STATE, "w"))
    print(json.dumps({"cid": cid, "invs": invs}))


def cleanup():
    H, _, _, _ = login()
    st = json.load(open(STATE))
    for i in st["invs"].values():
        print("inv del", requests.delete(f"{API}/quotes/{i}", headers=H, timeout=20).status_code)
    print("cust del", requests.delete(f"{API}/customers/{st['cid']}", headers=H, timeout=20).status_code)


{"seed": seed, "cleanup": cleanup}[sys.argv[1]]()
