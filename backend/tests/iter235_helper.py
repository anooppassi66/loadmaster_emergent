# Iteration 235 helper (Ravi): list Ravi's customers (GST type), recent trips/invoices, cleanup of TEST data.
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def login():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    tok = d.get("token") or d.get("sessionToken") or (d.get("session") or {}).get("token")
    return {"Authorization": f"Bearer {tok}"}, d


def main():
    h, d = login()
    cmd = sys.argv[1] if len(sys.argv) > 1 else "info"
    if cmd == "info":
        cs = requests.get(f"{BASE}/api/customers", headers=h).json()
        for c in cs:
            print(c.get("id"), "|", c.get("name"), "| type:", c.get("customerType"), "| gstin:", c.get("gstin"))
        bs = requests.get(f"{BASE}/api/business-settings", headers=h).json()
        print("biz gstRegistered:", bs.get("gstRegistered"), "invCounter", bs.get("invoiceCounter"), "bosCounter", bs.get("bosCounter"))
    elif cmd == "recent":
        cid = sys.argv[2]
        ts = [t for t in requests.get(f"{BASE}/api/trips", headers=h).json() if t.get("customerId") == cid]
        ts.sort(key=lambda t: t.get("createdAt") or "", reverse=True)
        for t in ts[:5]:
            print("TRIP", t["id"], t.get("dcNo"), t.get("date"), t.get("qty"), t.get("rate"), t.get("status"), "inv:", t.get("invoicedInInvoiceId"), "notes:", t.get("notes"), t.get("createdAt"))
        ivs = [i for i in requests.get(f"{BASE}/api/quotes", headers=h).json() if i.get("customerId") == cid]
        ivs.sort(key=lambda t: t.get("createdAt") or "", reverse=True)
        for i in ivs[:4]:
            print("INV", i["id"], i.get("number"), i.get("status"), "gst:", i.get("gstAmount"), i.get("gstPct"), "total:", i.get("total"), "bos:", i.get("isBillOfSupply") or i.get("kind") or i.get("docType"), i.get("createdAt"))
    elif cmd == "del":
        for spec in sys.argv[2:]:
            kind, oid = spec.split(":")
            r = requests.delete(f"{BASE}/api/{kind}/{oid}", headers=h)
            print("DELETE", kind, oid, r.status_code, r.text[:120])


if __name__ == "__main__":
    main()
