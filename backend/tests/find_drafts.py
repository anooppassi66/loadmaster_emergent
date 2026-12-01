# Helper: list customers with draft invoices for Task and Ravi admins
import os, requests, json
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
for phone in ["6363636363", "9666505054"]:
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": "2288"})
    tok = r.json().get("token") or r.json().get("sessionToken")
    s = requests.get(f"{BASE}/api/sync", headers={"Authorization": f"Bearer {tok}"}).json()
    print(phone, "keys:", list(s.keys())[:30])
    quotes = s.get("quotes") or []
    custs = {c["id"]: c for c in s.get("customers", [])}
    drafts = [q for q in quotes if q.get("documentType") == "invoice" and not q.get("voided") and (q.get("status") == "draft" or q.get("isDraft"))]
    print(" total quotes", len(quotes), "drafts", len(drafts))
    statuses = {}
    for q in quotes:
        statuses[q.get("status")] = statuses.get(q.get("status"), 0) + 1
    print(" statuses", statuses)
    for d in drafts:
        c = custs.get(d.get("customerId"), {})
        print("  ", d["id"], d.get("number"), d.get("total"), d.get("billOfSupply"), d.get("createdAt"), d.get("date"), "cust:", d.get("customerId"), c.get("name"), c.get("customerType"), c.get("gstin"))
