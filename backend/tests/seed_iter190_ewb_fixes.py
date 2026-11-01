# Iteration 190 — seed TEST_ invoices for E-Way Bill fix retest. Args: seed | validgst | restoregst | cleanup | show
import os, sys, time, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
A, C = "mvrlsc83-iyunfoj", "mvw3w5u6-lr6v9h2"
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
ORIG_FILE = "/tmp/iter190_orig_biz.json"


def inv(num, qty, hsn="25051011", **kw):
    sub = qty * 1000
    d = {"number": num, "adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent",
         "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": C,
         "billToName": "Twins Canduer", "billToGstin": "36CBWPA2030B1Z6", "billToAddress": "Plot 5, Miyapur, Hyderabad 500049",
         "placeOfSupply": "Telangana (36)",
         "items": [{"name": "TEST_Sand", "hsn": hsn, "qty": qty, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "subTotal": sub, "cgstAmount": sub * 0.025, "sgstAmount": sub * 0.025, "igstAmount": 0, "total": sub * 1.05}
    d.update(kw)
    return d


cmd = sys.argv[1] if len(sys.argv) > 1 else "seed"
if cmd == "cleanup":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-TESTEWB") or any(str(i.get("name", "")).startswith("TEST_") for i in (q.get("items") or [])):
            print("delete", q["number"], s.delete(f"{BASE}/api/quotes/{q['id']}").status_code)
elif cmd == "validgst":
    cur = s.get(f"{BASE}/api/business-settings").json()
    if not os.path.exists(ORIG_FILE):
        json.dump({"gstin": cur.get("gstin"), "address": cur.get("address")}, open(ORIG_FILE, "w"))
    print("orig", cur.get("gstin"), cur.get("address"))
    rr = s.patch(f"{BASE}/api/business-settings", json={"gstin": "36CBWPA2030B1Z6", "address": "KPHB Colony Kukatpally Hyderabad 500072"})
    print("patched", rr.status_code, rr.json().get("gstin"), rr.json().get("address"))
elif cmd == "restoregst":
    o = json.load(open(ORIG_FILE))
    rr = s.patch(f"{BASE}/api/business-settings", json=o)
    print("restored", rr.status_code, rr.json().get("gstin"), rr.json().get("address"))
elif cmd == "show":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-TESTEWB"):
            print(q["number"], q["id"], json.dumps(q.get("ewb")))
    b = s.get(f"{BASE}/api/business-settings").json()
    print("biz", b.get("gstin"), b.get("address"))
else:
    out = {}
    for key, body in {
        "big": inv("INV-TESTEWB-BIG", 60),
        "nohsn": inv("INV-TESTEWB-NOHSN", 60, hsn=""),
        "canc": inv("INV-TESTEWB-CANC", 60, ewb={"status": "cancelled", "number": "111122223333", "generatedAt": "2026-01-01T10:00:00Z",
                                                  "validUntil": "2026-01-03T18:29:59Z", "cancelReason": "Data Entry Mistake",
                                                  "fromPin": "500072", "toPin": "500049", "distanceKm": 120, "vehicleNo": "TS09AB1234"}),
        "cancsmall": inv("INV-TESTEWB-CANCSMALL", 40, ewb={"status": "cancelled", "number": "999988887777", "cancelReason": "Duplicate"}),
    }.items():
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out[key] = rr.json().get("id")
        print(key, rr.status_code, out[key], rr.json().get("ewb", {}).get("status") if isinstance(rr.json().get("ewb"), dict) else None)
    json.dump(out, open("/tmp/ewb190_ids.json", "w"))
