# Helper for iteration 450 (Create Invoice item sheet): list Ravi customers/materials/quotes, delete by id (quotes, materials)
import os, sys, json, requests

BASE = os.environ["BASE"].rstrip("/")


def tok():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken")


def main():
    t = tok()
    H = {"Authorization": f"Bearer {t}"}
    cmd = sys.argv[1]
    if cmd == "info":
        cs = requests.get(f"{BASE}/api/customers", headers=H).json()
        for c in cs:
            print("CUST", c.get("id"), c.get("name"), c.get("gstin"), c.get("creditDays"))
        ms = requests.get(f"{BASE}/api/materials", headers=H).json()
        for m in ms[:10]:
            print("MAT", m.get("id"), m.get("name"), m.get("hsn"))
    elif cmd == "quotes":
        qs = requests.get(f"{BASE}/api/quotes", headers=H).json()
        for q in qs:
            if q.get("id") in sys.argv[2:] or any(a in json.dumps(q) for a in sys.argv[2:]):
                print(json.dumps({k: q.get(k) for k in ["id", "number", "docType", "status", "customerId", "billToName", "poNumber", "date", "dueDate", "expiryDate", "billOfSupply", "isBos", "subtotal", "total", "notes", "items"]}, default=str)[:1500])
    elif cmd == "delq":
        for i in sys.argv[2:]:
            print(i, requests.delete(f"{BASE}/api/quotes/{i}", headers=H).status_code)
    elif cmd == "delm":
        for i in sys.argv[2:]:
            print(i, requests.delete(f"{BASE}/api/materials/{i}", headers=H).status_code)
    elif cmd == "list":
        qs = requests.get(f"{BASE}/api/quotes", headers=H).json()
        for q in qs[:8]:
            print(q.get("id"), q.get("number"), q.get("docType"), q.get("status"), q.get("billToName"), q.get("total"), q.get("createdAt"))
    elif cmd == "delc":
        for i in sys.argv[2:]:
            print(i, requests.delete(f"{BASE}/api/customers/{i}", headers=H).status_code)


main()
