# Iter 486 UI helper: inspect/create/delete TEST_ customers & sites (shipping address tests)
import os, sys, json, requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"


def hdr():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}, d.get("user", d)


def items(r):
    j = r.json()
    return j if isinstance(j, list) else j.get("items", [])


if __name__ == "__main__":
    h, u = hdr()
    cmd = sys.argv[1]
    if cmd == "cust":  # list TEST_ customers
        for x in items(requests.get(f"{API}/customers", headers=h)):
            if x.get("name", "").startswith("TEST_"):
                print(json.dumps({k: x.get(k) for k in ("id", "name", "address", "shippingSameAsBilling", "shippingAddresses")}))
    elif cmd == "mkcust":  # same-as-billing customer
        c = requests.post(f"{API}/customers", headers=h, json={"name": sys.argv[2], "address": "Plot 1, KPHB",
                          "city": "Kukatpally", "state": "Telangana (36)", "pincode": "500072", "adminId": u["id"]}).json()
        print(c["id"])
    elif cmd == "sites":
        for x in items(requests.get(f"{API}/sites", headers=h)):
            print(json.dumps({k: x.get(k) for k in ("id", "name", "pincode", "customerId")}))
    elif cmd == "quotes":
        for x in items(requests.get(f"{API}/quotes", headers=h)):
            if (x.get("billToName") or "").startswith("TEST_"):
                print(json.dumps({k: x.get(k) for k in ("id", "number", "billToName", "shipToAddress", "documentType")}))
    elif cmd in ("delsite", "delcust", "delquote"):
        coll = {"delsite": "sites", "delcust": "customers", "delquote": "quotes"}[cmd]
        print(requests.delete(f"{API}/{coll}/{sys.argv[2]}", headers=h).status_code)
