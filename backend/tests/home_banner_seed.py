# Home Smart Banner: create/delete a TEST_ draft trip for Task admin (multi-item banner check)
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("sessionToken") or d.get("token") or d.get("session", {}).get("token")


def main():
    t = token()
    h = {"Authorization": f"Bearer {t}"}
    cmd = sys.argv[1]
    if cmd == "create":
        mats = requests.get(f"{BASE}/api/materials", headers=h).json()
        m = mats[0]
        body = {"adminId": "mvrlsc83-iyunfoj", "customerId": "mwnckgd7-4pmbw1b", "customerName": "Ravi", "date": "2026-11-19",
                "materialId": m["id"], "materialName": m.get("name"), "status": "draft",
                "quantity": 1, "rate": 1, "amount": 1, "siteLandmark": "TEST_banner_draft"}
        r = requests.post(f"{BASE}/api/trips", json=body, headers=h)
        print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "status", "amount")}))
    elif cmd == "delete":
        r = requests.delete(f"{BASE}/api/trips/{sys.argv[2]}", headers=h)
        print(r.status_code, r.text[:200])
        g = requests.get(f"{BASE}/api/trips/{sys.argv[2]}", headers=h)
        print("GET after delete", g.status_code, g.text[:200])
    elif cmd == "customers":
        r = requests.get(f"{BASE}/api/customers", headers=h).json()
        print(json.dumps([{k: c.get(k) for k in ("id", "name", "openingBalance", "gstin", "deleted")} for c in r]))


main()
