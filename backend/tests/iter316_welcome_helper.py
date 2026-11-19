# Home Welcome Card: list/create/delete a TEST_ trip for Task admin (card hide/show check)
import os, sys, json, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("sessionToken") or d.get("token") or d.get("session", {}).get("token")


def main():
    h = {"Authorization": f"Bearer {token()}"}
    cmd = sys.argv[1]
    if cmd == "list":
        r = requests.get(f"{BASE}/api/trips", headers=h)
        d = r.json()
        print(r.status_code, len(d), json.dumps([{k: t.get(k) for k in ("id", "status", "adminId", "deleted")} for t in d][:10]))
    elif cmd == "create":
        mats = requests.get(f"{BASE}/api/materials", headers=h).json()
        custs = requests.get(f"{BASE}/api/customers", headers=h).json()
        m = mats[0] if mats else {}
        c = custs[0] if custs else {}
        body = {"adminId": "mvrlsc83-iyunfoj", "customerId": c.get("id"), "customerName": c.get("name"), "date": "2026-01-15",
                "materialId": m.get("id"), "materialName": m.get("name"), "status": "draft",
                "quantity": 1, "rate": 1, "amount": 1, "siteLandmark": "TEST_welcome_trip"}
        r = requests.post(f"{BASE}/api/trips", json=body, headers=h)
        print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "status", "amount")}))
    elif cmd == "sup_create":
        body = {"name": "TEST_WelcomeSup", "phone": sys.argv[2], "pin": "3164", "role": "supervisor", "createdBy": "mvrlsc83-iyunfoj"}
        r = requests.post(f"{BASE}/api/users", json=body, headers=h)
        print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "role", "phone")}))
    elif cmd == "sup_delete":
        r = requests.delete(f"{BASE}/api/users/{sys.argv[2]}", headers=h)
        print(r.status_code, r.text[:200])
    elif cmd == "delete":
        r = requests.delete(f"{BASE}/api/trips/{sys.argv[2]}", headers=h)
        print(r.status_code, r.text[:200])
        g = requests.get(f"{BASE}/api/trips/{sys.argv[2]}", headers=h)
        print("GET after delete", g.status_code, g.text[:200])


main()
