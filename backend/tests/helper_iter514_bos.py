# Helper iter 514: seed TEST_ Non-GST customer + 1 unbilled TEST trip for Ravi (BOS create UI test), inspect quotes, cascade-delete TEST customer.
import json
import os
import sys
import uuid
from datetime import date

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('sessionToken') or d.get('token')}"}
ADMIN = d["id"]
ST = "/tmp/iter514.json"
S = json.load(open(ST)) if os.path.exists(ST) else {}
cmd = sys.argv[1]

if cmd == "biz":
    me = {k: v for k, v in d.items() if k not in ("sessionToken", "token", "pin", "pinHash")}
    print({k: me.get(k) for k in ("id", "name", "gstRegistered", "businessType", "gstin")})
    r = requests.get(f"{API}/business", headers=H)
    print("business", r.status_code, r.text[:600])
elif cmd == "seed":
    cid = "TEST_c514_" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/customers", headers=H, json={"id": cid, "adminId": ADMIN, "name": "TEST_BOS Cust 514",
        "phone": "9000051401", "customerType": "non_gst", "openingBalance": 0})
    print("cust", r.status_code, r.text[:200])
    tid = "TEST_t514_" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/trips", headers=H, json={"id": tid, "adminId": ADMIN, "customerId": cid,
        "date": date.today().isoformat(), "siteLandmark": "TEST_site", "materialId": "mtwjs5lg-bfzvv52",
        "materialName": "M.Sand", "quantity": 10, "rate": 1000, "amount": 10000, "status": "completed"})
    print("trip", r.status_code, r.text[:300])
    json.dump({"c": cid, "t": tid}, open(ST, "w"))
elif cmd == "quotes":
    qs = requests.get(f"{API}/quotes", headers=H).json()
    for q in qs:
        if q.get("customerId") == S.get("c"):
            print(q["id"], q.get("number"), q.get("documentType"), q.get("isBos"), q.get("total"), len(q.get("items") or []),
                  [(i.get("description"), i.get("qty"), i.get("rate")) for i in (q.get("items") or [])])
elif cmd == "delcust":
    r = requests.delete(f"{API}/customers/{S['c']}", headers=H)
    print("del cust", r.status_code, r.text[:300])
