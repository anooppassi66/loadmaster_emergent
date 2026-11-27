# Helper iter 441: list Ravi's suppliers / customers / payments with txn counts (Payment method chips row test).
import os
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}


def get(c):
    x = requests.get(f"{API}/{c}", headers=H).json()
    return x if isinstance(x, list) else (x.get(c) or x.get("items") or [])


pays = get("payments")
sp = get("supplier_purchases")
trips = get("trips")
for s in get("suppliers"):
    n = sum(1 for p in pays if p.get("supplierId") == s["id"]) + sum(1 for p in sp if p.get("supplierId") == s["id"])
    print("SUP", s["id"], s.get("name"), n)
for c in get("customers"):
    n = sum(1 for p in pays if p.get("customerId") == c["id"]) + sum(1 for t in trips if t.get("customerId") == c["id"])
    print("CUS", c.get("partyType"), c["id"], c.get("name"), n)
for p in pays:
    print("PAY", p["id"], p.get("amount"), p.get("method"), p.get("customerId"), p.get("supplierId"))
