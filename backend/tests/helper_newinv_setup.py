# Helper: login as Task admin and list GST/non-GST customers + pending trip counts (New Invoice FAB tests)
import os, sys, json, requests
BASE = os.environ.get("EXPO_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0]
BASE = BASE.rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"})
print("login", r.status_code, r.text[:200] if r.status_code != 200 else "")
tok = r.json().get("token") or r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
print("TOKEN", tok)
cs = requests.get(f"{BASE}/api/customers", headers=H).json()
ts = requests.get(f"{BASE}/api/trips", headers=H).json()
if isinstance(ts, dict): ts = ts.get("trips") or ts.get("items") or []
if isinstance(cs, dict): cs = cs.get("customers") or cs.get("items") or []
for c in cs:
    mine = [t for t in ts if t.get("customerId") == c["id"]]
    pend = [t for t in mine if not t.get("invoicedInInvoiceId") and (t.get("status") or "published") in ("published", "completed")]
    print(c["id"], "|", c.get("name"), "|", c.get("gstin"), "| type", c.get("customerType") or c.get("type"), "| trips", len(mine), "pending", len(pend))
