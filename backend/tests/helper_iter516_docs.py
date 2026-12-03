# Helper iter 516 (read-only): inspect Avanthika trips (Ravi) & Murli payments (Task) for Receipt / Delivery Challan preview tests.
import os
import sys

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"


def login(phone, pin):
    d = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {d.get('sessionToken') or d.get('token')}"}


def dump(phone, cname):
    H = login(phone, "2288")
    custs = requests.get(f"{API}/customers", headers=H).json()
    cs = [c for c in custs if cname.lower() in (c.get("name") or "").lower()]
    for c in cs:
        print("CUST", c["id"], c.get("name"), c.get("phone"), "ob", c.get("openingBalance"))
        trips = [t for t in requests.get(f"{API}/trips", headers=H).json() if t.get("customerId") == c["id"]]
        for t in trips[:12]:
            print(" TRIP", t["id"], t.get("date"), t.get("dcNo"), t.get("materialName"), t.get("materialId"), t.get("quantity"),
                  t.get("rate"), t.get("amount"), t.get("status"), "veh", t.get("vehicleNumber") or t.get("vehicleId"),
                  "drv", t.get("driverName") or t.get("driverId"), "site", t.get("siteLandmark"), t.get("siteLocation"))
        pays = [p for p in requests.get(f"{API}/payments", headers=H).json() if p.get("customerId") == c["id"]]
        for p in pays[:15]:
            print(" PAY", p["id"], p.get("date"), p.get("receiptNo"), p.get("amount"), p.get("method"), p.get("note"),
                  "CN" if p.get("isCreditNote") else "")
    r = requests.get(f"{API}/business", headers=H)
    print("BIZ", r.status_code, r.text[:300])


dump(*sys.argv[1:3])
