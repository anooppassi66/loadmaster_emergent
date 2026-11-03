# Seed/inspect/cleanup helper for iteration 249 — Trips draft sheet (Approve/Edit/Delete only)
import os, sys, re, json, requests
from datetime import date
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
src = open("/app/backend/server.py").read()
m = re.search(r'@api\.post\("([^"]+)"[^\n]*\)\s*\nasync def signin', src)
s = requests.Session()
r = s.post(f"{BASE}/api{m.group(1)}", json={"phone": "6363636363", "pin": "2288"})
j = r.json()
tok = j.get("token") or j.get("sessionToken")
if not tok:
    print("login failed", r.status_code, j); sys.exit(1)
s.headers["Authorization"] = f"Bearer {tok}"
cmd = sys.argv[1]
TODAY = date.today().isoformat()

if cmd == "list":
    trips = s.get(f"{BASE}/api/trips").json()
    drafts = [t for t in trips if t.get("status") == "draft"]
    print("total", len(trips), "drafts", len(drafts))
    for t in drafts[:10]:
        print(json.dumps({k: t.get(k) for k in ("id", "date", "customerId", "status", "notes", "createdByUserId", "vehicleId", "materialId", "saleQty", "saleRate")}))
    print("sample approved:", json.dumps({k: trips[0].get(k) for k in ("id", "date", "status")}) if trips else None)
elif cmd == "seed":
    trips = s.get(f"{BASE}/api/trips").json()
    base = next((t for t in trips if t.get("status") != "draft"), None)
    body = {k: v for k, v in base.items() if k not in ("id", "_id", "createdAt", "updatedAt", "invoiceId", "invoiceNumber", "slipPhoto", "podPhoto", "photos", "royaltyPhoto")}
    body.update({"status": "draft", "date": TODAY, "notes": "TEST_draft_iter249"})
    rr = s.post(f"{BASE}/api/trips", json=body)
    print("seed", rr.status_code, rr.json().get("id"), rr.json().get("status"))
elif cmd == "delete":  # delete by id (notes field is not persisted by the Trip model)
    print("delete", sys.argv[2], s.delete(f"{BASE}/api/trips/{sys.argv[2]}").status_code)
else:
    for t in s.get(f"{BASE}/api/trips").json():
        if "TEST_draft_iter249" in str(t.get("notes", "")):
            print("delete", t["id"], s.delete(f"{BASE}/api/trips/{t['id']}").status_code)
