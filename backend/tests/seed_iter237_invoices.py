# Iteration 237 seed/cleanup: one Tax Invoice + one Bill of Supply for Ravi (customer Raky)
import sys, json, uuid, requests
from datetime import date
BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = BASE + "/api"
tok = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}).json()["sessionToken"]
H = {"Authorization": f"Bearer {tok}"}
CUST = "mvrhkqbz-emnml7k"
if sys.argv[1] == "seed":
    today = date.today().isoformat()
    out = {}
    for kind in ("tax", "bos"):
        bos = kind == "bos"
        iid = f"TEST237-{kind}-{uuid.uuid4().hex[:6]}"
        sub = 3000.0
        cg = 0 if bos else 75.0
        body = {"id": iid, "number": f"{'BOS' if bos else 'INV'}-T237-{kind.upper()}", "documentType": "invoice",
                "billOfSupply": bos, "date": today, "dueDate": today, "customerId": CUST, "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "billToName": "Raky",
                "billToGstin": "", "billToAddress": "", "placeOfSupply": "", "status": "sent",
                "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 3, "rate": 1000,
                           "cgstPct": 0 if bos else 2.5, "sgstPct": 0 if bos else 2.5}],
                "subTotal": sub, "cgstAmount": cg, "sgstAmount": cg, "igstAmount": 0, "total": sub + 2 * cg, "notes": ""}
        r = requests.post(f"{API}/quotes", json=body, headers=H)
        print(kind, r.status_code, r.text[:200])
        out[kind] = iid
    json.dump(out, open("/tmp/iter237_seed.json", "w"))
else:
    ids = json.load(open("/tmp/iter237_seed.json"))
    for iid in ids.values():
        r = requests.delete(f"{API}/quotes/{iid}", headers=H)
        print("del", iid, r.status_code)
