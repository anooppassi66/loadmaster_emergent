# Helper: list Ravi's GST customers + recent quotes/invoices (for Create Invoice UI test setup/cleanup)
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken") or d.get("session", {}).get("token")


def main():
    t = token()
    h = {"Authorization": f"Bearer {t}"}
    cmd = sys.argv[1] if len(sys.argv) > 1 else "list"
    if cmd == "list":
        cs = requests.get(f"{BASE}/api/customers", headers=h).json()
        for c in cs:
            print("CUST", c.get("id"), c.get("name"), c.get("gstin"), c.get("creditDays"))
        qs = requests.get(f"{BASE}/api/quotes", headers=h).json()
        qs = sorted(qs, key=lambda q: q.get("createdAt", ""))[-8:]
        for q in qs:
            print("DOC", q.get("id"), q.get("documentType"), q.get("billOfSupply"), q.get("number"), q.get("status"), q.get("billToName"),
                  q.get("date"), q.get("dueDate"), q.get("expiryDate"), q.get("poNumber"), q.get("placeOfSupply"),
                  q.get("subTotal"), q.get("cgstAmount"), q.get("sgstAmount"), q.get("igstAmount"), q.get("total"), len(q.get("items") or []))
    elif cmd == "get":
        q = requests.get(f"{BASE}/api/quotes", headers=h).json()
        for x in q:
            if x.get("id") == sys.argv[2]:
                print(json.dumps(x, indent=1)[:3000])
    elif cmd == "delete":
        for oid in sys.argv[2:]:
            r = requests.delete(f"{BASE}/api/quotes/{oid}", headers=h)
            print("DEL", oid, r.status_code, r.text[:200])


if __name__ == "__main__":
    main()
