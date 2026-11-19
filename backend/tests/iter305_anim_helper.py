# Iter 305: helper for trip add/delete animation UI tests (Ravi tenant).
# usage: python iter305_anim_helper.py draft <srcTripId>   -> clone src trip as TEST_ draft
#        python iter305_anim_helper.py delete <id> [...]   -> delete ids via API (cleanup)
import os, sys, requests
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split()[0]
tok = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
T = tok.get("token") or tok.get("sessionToken") or (tok.get("session") or {}).get("token")
H = {"Authorization": f"Bearer {T}"}
mode = sys.argv[1]
if mode == "draft":
    src = [t for t in requests.get(f"{BASE}/api/trips", headers=H).json() if t["id"] == sys.argv[2]][0]
    body = {k: v for k, v in src.items() if k not in ("id", "createdAt", "updatedAt", "dcNo", "invoicedInInvoiceId")}
    body.update({"status": "draft", "siteLandmark": "TEST_AnimDraft", "createdByUserId": src.get("createdByUserId")})
    r = requests.post(f"{BASE}/api/trips", json=body, headers=H)
    print(r.status_code, r.json().get("id"), r.json().get("status"))
elif mode == "delete":
    for i in sys.argv[2:]:
        r = requests.delete(f"{BASE}/api/trips/{i}", headers=H)
        print("DEL", i, r.status_code, r.text[:100])
