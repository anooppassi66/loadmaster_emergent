# Helper iter 513: read-only lookup (Avanthika saved rates / materials) + list & delete TEST_ trips created via UI (Save & Add New / ledger tint test).
import json
import os
import sys

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('sessionToken') or d.get('token')}"}
ADMIN = d["id"]
ST = "/tmp/iter513.json"
CUST = json.load(open(ST))["c"] if os.path.exists(ST) else None

if sys.argv[1] == "seed":
    # TEST_ customer with a saved M.Sand rate (no real customer has materialRates)
    import uuid
    cid = "TEST_c513_" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/customers", headers=H, json={"id": cid, "adminId": ADMIN, "name": "TEST_Rate Cust 513",
        "phone": "9000051301", "customerType": "non_gst", "openingBalance": 0, "materialRates": {"mtwjs5lg-bfzvv52": 1250}})
    print("cust", r.status_code, r.text[:200])
    json.dump({"c": cid}, open(ST, "w"))
elif sys.argv[1] == "delcust":
    print("del cust", requests.delete(f"{API}/customers/{CUST}", headers=H).status_code,
          "get", requests.get(f"{API}/customers/{CUST}", headers=H).status_code)

elif sys.argv[1] == "info":
    c = requests.get(f"{API}/customers/{CUST}", headers=H).json()
    print({k: v for k, v in c.items() if "rate" in k.lower() or k in ("name", "id")})
    ms = requests.get(f"{API}/materials", headers=H).json()
    for m in ms:
        print("MAT", m.get("id"), m.get("name"), {k: v for k, v in m.items() if "rate" in k.lower() or "price" in k.lower()})
    ds = requests.get(f"{API}/drivers", headers=H).json()
    print("DRIVERS", [(x.get("id"), x.get("name")) for x in ds][:5])
elif sys.argv[1] == "list":
    ts = requests.get(f"{API}/trips", headers=H).json()
    for t in ts:
        if t.get("customerId") == CUST:
            print(t["id"], t.get("status"), t.get("siteLandmark"), t.get("quantity"), t.get("rate"), t.get("createdAt"))
elif sys.argv[1] == "delete":
    for tid in sys.argv[2:]:
        print("del", tid, requests.delete(f"{API}/trips/{tid}", headers=H).status_code,
              "get", requests.get(f"{API}/trips/{tid}", headers=H).status_code)
