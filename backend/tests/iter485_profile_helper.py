# Iter 485 UI helper: create/delete TEST_ customer (+site) for Customer Profile UI tests
import os, sys, json, requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"


def hdr():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}, d.get("user", d)


if __name__ == "__main__":
    h, u = hdr()
    if sys.argv[1] == "create":
        c = requests.post(f"{API}/customers", headers=h, json={
            "name": "TEST_ProfileUI", "phone": "9876500486", "email": "profui@example.com",
            "address": "Plot 12, KPHB", "city": "Kukatpally", "state": "Telangana (36)", "pincode": "500072",
            "customerType": "gst", "gstin": "36AABCU9603R1ZM", "ledgerName": "TEST Profile Pvt Ltd",
            "creditDays": 45, "openingBalance": 1500, "followUp": True, "followUpNote": "Call on Monday",
            "adminId": u["id"]}).json()
        c2 = requests.post(f"{API}/customers", headers=h, json={
            "name": "TEST_ProfileNG", "customerType": "non_gst", "adminId": u["id"]}).json()
        s = requests.post(f"{API}/sites", headers=h, json={"name": "TEST_SiteA", "location": "KPHB Phase 1",
                                                            "pincode": "500072", "customerId": c["id"], "adminId": u["id"]}).json()
        print(json.dumps({"cid": c["id"], "cid2": c2["id"], "sid": s["id"]}))
    elif sys.argv[1] == "sites":
        r = requests.get(f"{API}/sites", headers=h).json()
        items = r if isinstance(r, list) else r.get("items", [])
        print(json.dumps([{"id": x["id"], "name": x["name"]} for x in items if x.get("customerId") == sys.argv[2]]))
    elif sys.argv[1] == "cust":
        r = requests.get(f"{API}/customers", headers=h).json()
        items = r if isinstance(r, list) else r.get("items", [])
        print(json.dumps([{k: x.get(k) for k in ("id", "name", "email")} for x in items if x.get("id") == sys.argv[2]]))
    elif sys.argv[1] == "delsite":
        print(requests.delete(f"{API}/sites/{sys.argv[2]}", headers=h).status_code)
    elif sys.argv[1] == "delcust":
        print(requests.delete(f"{API}/customers/{sys.argv[2]}", headers=h).status_code)
