# Probe: fetch customer/supplier payment data to cross-check "Last received" on Customer Details card (read-only)
import os, sys, requests, json
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")

def login(phone, pin):
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    d = r.json()
    return d.get("token") or d.get("sessionToken") or (d.get("session") or {}).get("token"), d

for phone, cust_ids in [("9666505054", ["mvlxy911-bn785vg"]), ("6363636363", ["mwnfmyma-59c7wjr", "mwnt2lbt-d5n7nbi", "mwnckgd7-4pmbw1b"])]:
    tok, raw = login(phone, "2288")
    if not tok:
        print("login failed", phone, str(raw)[:300]); continue
    s = requests.get(f"{BASE}/api/sync", headers={"Authorization": f"Bearer {tok}"}).json()
    print(phone, "keys:", list(s.keys())[:20])
    custs = {c["id"]: c.get("name") for c in s.get("customers", [])}
    for cid in cust_ids:
        pays = [p for p in s.get("payments", []) if p.get("customerId") == cid and not p.get("deleted")]
        pays.sort(key=lambda p: str(p.get("date")), reverse=True)
        print(" ", cid, custs.get(cid), "payments:", [(p.get("date"), p.get("amount"), p.get("isCreditNote")) for p in pays[:4]])
    sups = s.get("suppliers", [])
    print("  suppliers:", [(x.get("id"), x.get("name")) for x in sups[:8]])
