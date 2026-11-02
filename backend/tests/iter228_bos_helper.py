# Iteration 228 helper: inspect Ravi's business GST status, customers, counters and cleanup BOS/INV docs created during UI tests
# usage: EXPO_PUBLIC_BACKEND_URL=<url> python iter228_bos_helper.py info | snapshot | cleanup
import json, os, sys
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
SNAP = "/tmp/iter228_snapshot.json"


def login():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
    d = r.json()
    return {"Authorization": f"Bearer {d['sessionToken']}"}, (d.get("user") or d).get("id")


def quotes(H):
    r = requests.get(f"{API}/quotes", headers=H, timeout=30)
    return r.json() if r.status_code == 200 else []


def info():
    H, uid = login()
    bs = requests.get(f"{API}/business-settings", headers=H, timeout=20).json()
    print("biz", {k: bs.get(k) for k in ("name", "gstin", "gstRegistered", "invoiceCounter", "quoteCounter", "bosCounter")})
    print("peek", requests.get(f"{API}/business-settings/peek-counters", headers=H, timeout=20).text[:200])
    cs = requests.get(f"{API}/customers", headers=H, timeout=20).json()
    print("customers", len(cs))
    for c in cs[:40]:
        print("  ", c.get("id"), c.get("name"), "|gstin:", c.get("gstin") or "-")
    qs = quotes(H)
    print("quotes", len(qs))
    for q in qs[-15:]:
        print("  ", q.get("id"), q.get("number"), q.get("documentType"), "bos" if q.get("billOfSupply") else "", q.get("billToName"), q.get("total"), q.get("customerId"))


def snapshot():
    H, _ = login()
    ids = [q.get("id") for q in quotes(H)]
    bs = requests.get(f"{API}/business-settings", headers=H, timeout=20).json()
    json.dump({"ids": ids, "biz": bs}, open(SNAP, "w"))
    print("snapshot", len(ids), {k: bs.get(k) for k in ("invoiceCounter", "quoteCounter", "bosCounter")})


def cleanup():
    H, _ = login()
    st = json.load(open(SNAP))
    for q in quotes(H):
        if q.get("id") not in st["ids"]:
            print("del", q.get("number"), requests.delete(f"{API}/quotes/{q.get('id')}", headers=H, timeout=20).status_code)
    b = st["biz"]
    body = {k: b.get(k) for k in ("invoiceCounter", "quoteCounter", "bosCounter") if b.get(k) is not None}
    print("restore counters", body, requests.patch(f"{API}/business-settings", headers=H, json=body, timeout=20).status_code)


if __name__ == "__main__":
    {"info": info, "snapshot": snapshot, "cleanup": cleanup}[sys.argv[1]]()
