# Iteration 319 — Create Invoice pending-trips note (GST vs Non-GST customer). Args: inspect | seed | cleanup. Seeds a TEST_ GST customer + trips under admin Task.
import os, sys, json, requests
from datetime import date

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
STATE = "/tmp/iter319_ids.json"
cmd = sys.argv[1] if len(sys.argv) > 1 else "inspect"

if cmd == "inspect":
    custs = s.get(f"{BASE}/api/customers").json()
    trips = s.get(f"{BASE}/api/trips").json()
    quotes = s.get(f"{BASE}/api/quotes").json()
    reserved = {tid for q in quotes if q.get("documentType") == "invoice" for tid in (q.get("pendingTripIds") or [])}
    print("admin", A, "customers", len(custs), "trips", len(trips))
    for c in custs:
        ts = [t for t in trips if t.get("customerId") == c["id"]]
        open_ = [t for t in ts if not t.get("invoicedInInvoiceId") and t["id"] not in reserved and (t.get("status") or "published") in ("published", "completed")]
        loose = [t for t in ts if not t.get("invoicedInInvoiceId") and t["id"] not in reserved and t.get("status") not in ("draft", "cancelled")]
        print(c["id"], repr(c.get("name")), "type", c.get("customerType"), "gstin", c.get("gstin"), "trips", len(ts),
              "open", len(open_), sum(float(t.get("amount") or 0) for t in open_), "quoteCount", len(loose),
              "statuses", sorted({str(t.get("status")) for t in ts}))
elif cmd == "seed":
    c = s.post(f"{BASE}/api/customers", json={"name": "TEST_319 GstCo", "gstin": "36CBWPA2030B1Z6", "customerType": "gst", "creditDays": 0, "adminId": A}).json()
    cid = c["id"]
    tids = []
    today = date.today().isoformat()
    for i, (st, amt) in enumerate([("published", 5000), ("published", 7000), ("draft", 3000), ("cancelled", 2000), ("published", 4000)]):
        t = s.post(f"{BASE}/api/trips", json={"adminId": A, "customerId": cid, "customerName": "TEST_319 GstCo", "date": today, "status": st,
                                              "amount": amt, "quantity": 10, "rate": amt / 10, "materialId": "mvrmgm2n-o9jgr9q", "materialName": "Robo Sand", "vehicleId": "mvrpitdw-pb8l2zj", "vehicleNumber": "TS31TA0524", "gstTrip": True, "billType": "gst", "note": f"TEST_319 {i}"})
        print("trip", st, t.status_code, t.text[:120])
        tids.append(t.json().get("id"))
    # Draft invoice reserving the last published trip (4000) -> must not be counted.
    q = s.post(f"{BASE}/api/quotes", json={"number": "INV-T319-DRF", "adminId": A, "documentType": "invoice", "status": "draft", "date": today,
                                           "customerId": cid, "billToName": "TEST_319 GstCo", "billToGstin": "36CBWPA2030B1Z6", "pendingTripIds": [tids[4]],
                                           "items": [{"name": "TEST_Sand", "qty": 10, "rate": 400}], "subTotal": 4000, "total": 4200})
    print("draft inv", q.status_code, q.text[:120])
    json.dump({"cust": cid, "trips": tids, "inv": q.json().get("id")}, open(STATE, "w"))
    print("STATE", json.load(open(STATE)))
else:
    st = json.load(open(STATE))
    if st.get("inv"):
        print("del inv", s.delete(f"{BASE}/api/quotes/{st['inv']}").status_code)
    for t in st["trips"]:
        if t:
            print("del trip", t, s.delete(f"{BASE}/api/trips/{t}").status_code)
    print("del cust", s.delete(f"{BASE}/api/customers/{st['cust']}").status_code)
