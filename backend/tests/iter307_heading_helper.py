# Iter 307: helper for date-heading collapse UI tests (Ravi tenant).
# usage: python iter307_heading_helper.py list                 -> list trips (id,date,status,customer)
#        python iter307_heading_helper.py draft <srcId> <date>  -> clone src trip as TEST_ draft on date
#        python iter307_heading_helper.py get <id>              -> show trip (deleted flag)
#        python iter307_heading_helper.py delete <id> [...]     -> delete ids via API (cleanup)
import os, sys, requests
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split()[0]
tok = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
T = tok.get("token") or tok.get("sessionToken") or (tok.get("session") or {}).get("token")
H = {"Authorization": f"Bearer {T}"}
mode = sys.argv[1]
trips = requests.get(f"{BASE}/api/trips", headers=H).json()
if mode == "list":
    for t in trips:
        print(t["id"], t.get("date"), t.get("status"), t.get("customerId"), t.get("siteLandmark"), t.get("deleted"))
elif mode == "draft":
    src = [t for t in trips if t["id"] == sys.argv[2]][0]
    body = {k: v for k, v in src.items() if k not in ("id", "createdAt", "updatedAt", "dcNo", "invoicedInInvoiceId")}
    body.update({"status": "draft", "siteLandmark": "TEST_HeadingDraft", "date": sys.argv[3], "createdByUserId": src.get("createdByUserId")})
    r = requests.post(f"{BASE}/api/trips", json=body, headers=H)
    print(r.status_code, r.json().get("id"), r.json().get("status"), r.json().get("date"))
elif mode == "get":
    for t in trips:
        if t["id"] == sys.argv[2]:
            print(t)
            break
    else:
        print("NOT IN LIST (deleted?)")
elif mode == "delete":
    for i in sys.argv[2:]:
        r = requests.delete(f"{BASE}/api/trips/{i}", headers=H)
        print("DEL", i, r.status_code, r.text[:100])
