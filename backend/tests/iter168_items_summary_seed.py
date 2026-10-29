# Iteration 168 seed: TEST_ customer + sent invoices with 1 / 2 / 3 items (GST 5% = cgst 2.5 + sgst 2.5) and a 2-item bill of supply
# Verifies customer-ledger "View Items" toggle for 1+ items and items summary (Items Total / GST) for 2+ items
# usage: EXPO_PUBLIC_BACKEND_URL=<url> python iter168_items_summary_seed.py seed | cleanup
import json, os, sys, uuid
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
STATE = "/tmp/iter168_seed.json"


def it(name, qty, rate, half=2.5):
    return {"name": name, "qty": qty, "rate": rate, "cgstPct": half, "sgstPct": half, "hsn": "25051011"}


ITEMS = {
    "one": ([it("TEST Sand Single", 4, 750)], False),
    "two": ([it("TEST Sand", 2, 500), it("TEST Gravel", 3, 400)], False),
    "three": ([it("TEST M-Sand Fine", 10, 1200), it("TEST 20mm Jelly", 2.5, 800), it("TEST Dust", 4, 350)], False),
    "bos": ([it("TEST BOS Sand", 2, 1000, 0), it("TEST BOS Gravel", 1, 1500, 0)], True),
}


def login():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"Authorization": f"Bearer {d['sessionToken']}"}, uid, d["sessionToken"], d.get("user") or d


def seed():
    H, uid, tok, user = login()
    cid = "test168c-" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/customers", headers=H, json={"id": cid, "adminId": uid, "name": "TEST_ItemsSummaryCust", "phone": "9000016801"}, timeout=20)
    print("customer", r.status_code, r.text[:120])
    invs, expect = {}, {}
    for i, (k, (items, bos)) in enumerate(ITEMS.items()):
        qid = f"test168{k}-" + uuid.uuid4().hex[:6]
        sub = sum(x["qty"] * x["rate"] for x in items)
        cg = sum(x["qty"] * x["rate"] * x["cgstPct"] / 100 for x in items)
        sg = sum(x["qty"] * x["rate"] * x["sgstPct"] / 100 for x in items)
        body = {"id": qid, "adminId": uid, "number": f"{'BOS' if bos else 'INV'}-9168{i}", "documentType": "invoice",
                "billOfSupply": bos, "status": "sent", "date": f"2026-01-1{i + 2}", "dueDate": f"2026-02-1{i + 2}",
                "customerId": cid, "billToName": "TEST_ItemsSummaryCust", "items": items,
                "subTotal": round(sub, 2), "cgstAmount": round(cg, 2), "sgstAmount": round(sg, 2), "total": round(sub + cg + sg, 2)}
        r = requests.post(f"{API}/quotes", headers=H, json=body, timeout=20)
        print("inv", k, r.status_code, r.text[:100])
        invs[k] = qid
        expect[k] = {"sub": sub, "gst": cg + sg, "total": sub + cg + sg}
    st = {"cid": cid, "invs": invs, "expect": expect, "token": tok, "user": user}
    json.dump(st, open(STATE, "w"))
    print(json.dumps({"cid": cid, "invs": invs, "expect": expect}))


def cleanup():
    H, _, _, _ = login()
    st = json.load(open(STATE))
    for i in st["invs"].values():
        print("inv del", requests.delete(f"{API}/quotes/{i}", headers=H, timeout=20).status_code)
    print("cust del", requests.delete(f"{API}/customers/{st['cid']}", headers=H, timeout=20).status_code)


{"seed": seed, "cleanup": cleanup}[sys.argv[1]]()
