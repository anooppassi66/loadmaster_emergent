# Iteration 191 — seed TEST_ invoices for E-Way Bills page (status tabs) + exclude/restore UI. Args: seed | validgst | restoregst | cleanup | show
import os, sys, time, json, requests
from datetime import datetime, timedelta, timezone

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
A, C = "mvrlsc83-iyunfoj", "mvw3w5u6-lr6v9h2"
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
ORIG_FILE = "/tmp/iter191_orig_biz.json"
iso = lambda d: d.astimezone(timezone.utc).isoformat()
now = datetime.now(timezone.utc)


def inv(num, qty, **kw):
    sub = qty * 1000
    d = {"number": num, "adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent",
         "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": C,
         "billToName": "Twins Canduer", "billToGstin": "36CBWPA2030B1Z6", "billToAddress": "Plot 5, Miyapur, Hyderabad 500049",
         "placeOfSupply": "Telangana (36)",
         "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": qty, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "subTotal": sub, "cgstAmount": sub * 0.025, "sgstAmount": sub * 0.025, "igstAmount": 0, "total": sub * 1.05}
    d.update(kw)
    return d


R = {"fromPin": "500072", "toPin": "500049", "distanceKm": 120, "vehicleNo": "TS09AB1234"}
cmd = sys.argv[1] if len(sys.argv) > 1 else "seed"
if cmd == "cleanup":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-TESTEWB"):
            print("delete", q["number"], s.delete(f"{BASE}/api/quotes/{q['id']}").status_code)
elif cmd == "validgst":
    cur = s.get(f"{BASE}/api/business-settings").json()
    if not os.path.exists(ORIG_FILE):
        json.dump({"gstin": cur.get("gstin"), "address": cur.get("address")}, open(ORIG_FILE, "w"))
    rr = s.patch(f"{BASE}/api/business-settings", json={"gstin": "36CBWPA2030A1ZB", "address": "KPHB Colony Kukatpally Hyderabad 500072"})
    print("patched", rr.status_code, rr.json().get("gstin"), rr.json().get("address"))
elif cmd == "restoregst":
    o = json.load(open(ORIG_FILE)) if os.path.exists(ORIG_FILE) else {"gstin": "36CBWPA20301ZB", "address": "KPHB Colony Kukatpally Hyderabad"}
    rr = s.patch(f"{BASE}/api/business-settings", json=o)
    print("restored", rr.status_code, rr.json().get("gstin"), rr.json().get("address"))
elif cmd == "show":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-TESTEWB"):
            print(q["number"], q["id"], q.get("status"), json.dumps(q.get("ewb")))
    b = s.get(f"{BASE}/api/business-settings").json()
    print("biz", b.get("gstin"), b.get("address"))
else:
    out = {}
    for key, body in {
        "big": inv("INV-TESTEWB-BIG", 60),
        "smalldraft": inv("INV-TESTEWB-SMALLDRAFT", 40, ewb={"status": "draft", **R}),
        "small": inv("INV-TESTEWB-SMALL", 40),
        "draftinv": inv("INV-TESTEWB-DRAFTINV", 60, status="draft"),
        "active": inv("INV-TESTEWB-ACTIVE", 60, ewb={"status": "generated", "number": "222233334444", "generatedAt": iso(now),
                                                     "validUntil": iso(now + timedelta(days=2)), **R}),
        "expired": inv("INV-TESTEWB-EXPIRED", 60, ewb={"status": "generated", "number": "555566667777", "generatedAt": iso(now - timedelta(days=5)),
                                                       "validUntil": iso(now - timedelta(days=3)), **R}),
        "canc": inv("INV-TESTEWB-CANC", 60, ewb={"status": "cancelled", "number": "111122223333", "cancelReason": "Duplicate", **R}),
        "excl": inv("INV-TESTEWB-EXCL", 60, ewb={"status": "excluded", **R}),
    }.items():
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out[key] = rr.json().get("id")
        print(key, rr.status_code, out[key])
    json.dump(out, open("/tmp/ewb191_ids.json", "w"))
