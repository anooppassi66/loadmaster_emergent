"""Iter 406 helper: mksup (TEST_ supplier + one photo purchase via API) / show / del (cleanup by id)."""
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
SID = "TEST_sup_ui406"
PID = "TEST_sp_ui406_photo"
PNG = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGklEQVR42mP8z8BQz0AEYBxVSF+FAP0dAQBXKwH/"
       "kb9ZKQAAAABJRU5ErkJggg==")
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
cmd = sys.argv[1]
if cmd == "mksup":
    r = s.post(f"{API}/customers", json={"id": SID, "adminId": d["id"], "name": "TEST_Supplier406", "phone": "9000040601",
                                         "partyType": "supplier", "customerType": "non_gst", "openingBalance": 0})
    print("sup", r.status_code)
    r = s.post(f"{API}/supplier_purchases", json={"id": PID, "adminId": d["id"], "supplierId": SID, "amount": 500,
                                                   "date": "2026-01-10T10:00:00.000Z", "note": "TEST_ photo row", "photo": PNG})
    print("photo purchase", r.status_code)
elif cmd == "show":
    rows = [r for r in s.get(f"{API}/supplier_purchases").json() if r.get("supplierId") == SID]
    for r in rows:
        print(json.dumps({k: (v[:30] if isinstance(v, str) and k == "photo" else v) for k, v in r.items()}))
    pays = [p for p in s.get(f"{API}/payments").json() if p.get("customerId") == SID]
    print("payments", len(pays), [(p["id"], p.get("amount")) for p in pays])
elif cmd == "del":
    for r in [r for r in s.get(f"{API}/supplier_purchases").json() if r.get("supplierId") == SID]:
        print("del sp", r["id"], s.delete(f"{API}/supplier_purchases/{r['id']}").status_code)
    for p in [p for p in s.get(f"{API}/payments").json() if p.get("customerId") == SID]:
        print("del pay", p["id"], s.delete(f"{API}/payments/{p['id']}").status_code)
    print("del sup", s.delete(f"{API}/customers/{SID}").status_code)
