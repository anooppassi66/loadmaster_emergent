# Customer-Details draft-in-ledger test data (iteration 491): creates a TEST_ GST customer under Task
# with 1 sent invoice + 3 drafts (GST today, GST backdated date, BOS 10d old). `cleanup` deletes by id.
import os, sys, json, time, requests
from datetime import datetime, timedelta, timezone

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
STATE = "/tmp/draft_ledger_ids.json"


def tok():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"})
    r.raise_for_status()
    return {"Authorization": "Bearer " + r.json()["sessionToken"]}


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def seed():
    h = tok()
    now = datetime.now(timezone.utc)
    tag = str(int(time.time()))[-5:]
    cid = f"TEST_cust_491_{tag}"
    cust = {"id": cid, "name": f"TEST_DraftLedger {tag}", "phone": "9000049100", "customerType": "gst",
            "gstin": "36AABCU9603R1ZM", "address": "Hyderabad", "createdAt": iso(now)}
    r = requests.post(f"{BASE}/api/customers", json=cust, headers=h); print("customer", r.status_code, r.text[:200])
    item = [{"name": "10MM", "hsn": "25171020", "qty": 10, "rate": 100, "cgstPct": 2.5, "sgstPct": 2.5}]
    base = {"customerId": cid, "documentType": "invoice", "items": item, "billToName": cust["name"],
            "billToGstin": cust["gstin"], "placeOfSupply": "Telangana (36)", "subTotal": 1000.0,
            "cgstAmount": 25.0, "sgstAmount": 25.0, "igstAmount": 0.0, "total": 1050.0}
    d2 = (now - timedelta(days=2))
    docs = [
        {**base, "id": f"TEST_sent_{tag}", "number": f"TEST-INV-{tag}", "status": "sent", "date": d2.strftime("%Y-%m-%d"),
         "dueDate": (now + timedelta(days=5)).strftime("%Y-%m-%d"), "createdAt": iso(d2), "billOfSupply": False},
        {**base, "id": f"TEST_drfA_{tag}", "number": f"TEST-DRFA-{tag}", "status": "draft", "date": now.strftime("%Y-%m-%d"),
         "dueDate": (now + timedelta(days=7)).strftime("%Y-%m-%d"), "createdAt": iso(now - timedelta(minutes=5)), "billOfSupply": False},
        # backdated: invoice date 5 days ago but created 1 day ago -> tests day-header placement
        {**base, "id": f"TEST_drfB_{tag}", "number": f"TEST-DRFB-{tag}", "status": "draft", "date": (now - timedelta(days=5)).strftime("%Y-%m-%d"),
         "createdAt": iso(now - timedelta(days=1)), "billOfSupply": False},
        {**base, "id": f"TEST_drfC_{tag}", "number": f"BOS-T{tag}", "status": "draft", "date": (now - timedelta(days=10)).strftime("%Y-%m-%d"),
         "createdAt": iso(now - timedelta(days=10)), "billOfSupply": True, "cgstAmount": 0, "sgstAmount": 0, "total": 1000.0},
    ]
    ids = []
    for d in docs:
        r = requests.post(f"{BASE}/api/quotes", json=d, headers=h); print("quote", d["id"], r.status_code, r.text[:150])
        ids.append(d["id"])
    json.dump({"customer": cid, "quotes": ids}, open(STATE, "w"))
    print(json.dumps({"customer": cid, "quotes": ids}))


def cleanup():
    h = tok(); st = json.load(open(STATE))
    for q in st["quotes"]:
        r = requests.delete(f"{BASE}/api/quotes/{q}", headers=h); print("del quote", q, r.status_code)
    r = requests.delete(f"{BASE}/api/customers/{st['customer']}", headers=h); print("del cust", r.status_code)


if __name__ == "__main__":
    seed() if sys.argv[1:] == ["seed"] else cleanup()
