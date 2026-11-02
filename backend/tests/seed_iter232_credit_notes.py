# Iteration 232 — add a TEST_ credit note against INV-T231-DUEIN (run after seed_iter231_invoice_rows.py seed). Args: seed | cleanup | show
import os, sys, requests
from datetime import date

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
A = r.json()["id"]
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {r.json()['sessionToken']}", "Content-Type": "application/json"})
cmd = sys.argv[1] if len(sys.argv) > 1 else "seed"


def test_cns():
    return [c for c in s.get(f"{BASE}/api/credit_notes").json() if str(c.get("reasonNote", "")).startswith("TEST_232")]


if cmd == "cleanup":
    for c in test_cns():
        print("delete cn", c["number"], s.delete(f"{BASE}/api/credit_notes/{c['id']}").status_code)
elif cmd == "show":
    for c in s.get(f"{BASE}/api/credit_notes").json():
        print(c["number"], c["id"], c.get("invoiceNumber"), c.get("total"), c.get("status"), c.get("reasonNote"))
else:
    inv = next(q for q in s.get(f"{BASE}/api/quotes").json() if q.get("number") == "INV-T231-DUEIN")
    body = {"adminId": A, "number": "", "date": date.today().isoformat(), "invoiceId": inv["id"], "invoiceNumber": inv["number"],
            "invoiceDate": inv["date"], "customerId": inv["customerId"], "billToName": inv["billToName"], "billToGstin": inv.get("billToGstin", ""),
            "reason": "material_return", "reasonNote": "TEST_232 cn",
            "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 5, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5, "sourceIndex": 0}],
            "subTotal": 5000, "cgstAmount": 125, "sgstAmount": 125, "igstAmount": 0, "total": 5250}
    rr = s.post(f"{BASE}/api/credit_notes", json=body)
    print("cn", rr.status_code, rr.json().get("id"), rr.json().get("number"), "invoice", inv["id"])
