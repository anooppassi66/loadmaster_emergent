# Iteration 230 — seed TEST_ invoices under Ravi for E-Way Bill threshold rules (inter/intra limit, exempt lines, BoS). Args: seed | gstin | restore | cleanup | show
import os, sys, time, json, requests
from datetime import datetime, timedelta, timezone

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
C = s.get(f"{BASE}/api/customers").json()[0]["id"]
iso = lambda d: d.astimezone(timezone.utc).isoformat()
now = datetime.now(timezone.utc)
R = {"fromPin": "500072", "toPin": "500049", "distanceKm": 120, "vehicleNo": "TS09AB1234"}


def inv(num, qty, pos="Telangana (36)", gstin="36CBWPA2030B1Z6", extra_items=None, **kw):
    sub = qty * 1000
    items = [{"name": "TEST_Sand", "hsn": "25051011", "qty": qty, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}]
    total = sub * 1.05
    for it in extra_items or []:
        items.append(it)
        sub += it["qty"] * it["rate"]
        total += it["qty"] * it["rate"]
    d = {"number": num, "adminId": A, "documentType": "invoice", "billOfSupply": False, "status": "sent",
         "date": time.strftime("%Y-%m-%d"), "dueDate": time.strftime("%Y-%m-%d"), "customerId": C,
         "billToName": "TEST_Cust", "billToGstin": gstin, "billToAddress": "Plot 5, Miyapur, Hyderabad 500049",
         "placeOfSupply": pos, "items": items, "subTotal": sub, "cgstAmount": qty * 25, "sgstAmount": qty * 25,
         "igstAmount": 0, "total": total}
    d.update(kw)
    return d


cmd = sys.argv[1] if len(sys.argv) > 1 else "seed"
if cmd == "cleanup":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-T230"):
            print("delete", q["number"], s.delete(f"{BASE}/api/quotes/{q['id']}").status_code)
elif cmd == "gstin":
    print(s.patch(f"{BASE}/api/business-settings", json={"gstin": "36AABCU9603R1ZM", "address": "KPHB Colony Hyderabad 500072"}).json().get("gstin"))
elif cmd == "restore":
    rr = s.patch(f"{BASE}/api/business-settings", json={"gstin": "", "address": "", "ewbIntraThreshold": 50000}).json()
    print("restored", rr.get("gstin"), rr.get("address"), rr.get("ewbIntraThreshold"))
elif cmd == "show":
    for q in s.get(f"{BASE}/api/quotes").json():
        if str(q.get("number", "")).startswith("INV-T230"):
            print(q["number"], q["id"], q.get("status"), q.get("voided"), json.dumps(q.get("ewb")))
    b = s.get(f"{BASE}/api/business-settings").json()
    print("biz", b.get("gstin"), b.get("address"), b.get("ewbIntraThreshold"))
else:
    out = {}
    for key, body in {
        "intra105": inv("INV-T230-INTRA105", 100),
        "inter63": inv("INV-T230-INTER63", 60, pos="Karnataka (29)", gstin="29AABCU9603R1ZJ"),
        "small": inv("INV-T230-SMALL", 40),
        "smalldraft": inv("INV-T230-SMALLDRAFT", 40, ewb={"status": "draft", **R}),
        "exempt": inv("INV-T230-EXEMPT", 30, extra_items=[{"name": "TEST_Nil", "hsn": "2505", "qty": 30, "rate": 1000, "cgstPct": 0, "sgstPct": 0}]),
        "draftinv": inv("INV-T230-DRAFTINV", 60, status="draft"),
        "bos": inv("INV-T230-BOS", 100, billOfSupply=True),
        "active": inv("INV-T230-ACTIVE", 60, ewb={"status": "generated", "number": "229922992299", "generatedAt": iso(now),
                                                  "validUntil": iso(now + timedelta(days=2)), **R}),
        "expired": inv("INV-T230-EXPIRED", 60, ewb={"status": "generated", "number": "229911112222", "generatedAt": iso(now - timedelta(days=5)),
                                                    "validUntil": iso(now - timedelta(days=3)), **R}),
        "canc": inv("INV-T230-CANC", 60, ewb={"status": "cancelled", "number": "229933334444", "cancelReason": "Duplicate", **R}),
        "excl": inv("INV-T230-EXCL", 60, ewb={"status": "excluded", **R}),
        "smallexcl": inv("INV-T230-SMALLEXCL", 40, ewb={"status": "excluded", **R}),
        "smallcanc": inv("INV-T230-SMALLCANC", 40, ewb={"status": "cancelled", "number": "230955556666", "cancelReason": "Dup", **R}),
    }.items():
        rr = s.post(f"{BASE}/api/quotes", json=body)
        out[key] = rr.json().get("id")
        print(key, rr.status_code, out[key])
    json.dump(out, open("/tmp/ewb230_ids.json", "w"))
