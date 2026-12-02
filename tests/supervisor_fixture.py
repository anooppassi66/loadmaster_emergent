# Create / delete a TEST_ supervisor under Task admin (for Parties supervisor-role check)
import os, sys, json, requests
BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
assert BASE, "EXPO_PUBLIC_BACKEND_URL missing"


def admin_token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken") or (d.get("session") or {}).get("token"), d


if __name__ == "__main__":
    tok, raw = admin_token()
    if not tok:
        print("NO TOKEN", json.dumps(raw)[:500]); sys.exit(1)
    h = {"Authorization": f"Bearer {tok}"}
    if sys.argv[1] == "create":
        r = requests.post(f"{BASE}/api/users", headers=h, json={"name": "TEST_Sup Parties", "phone": "9000077711", "pin": "4321", "role": "supervisor"})
        print(r.status_code, r.text[:300])
    else:
        r = requests.delete(f"{BASE}/api/users/{sys.argv[2]}", headers=h)
        print(r.status_code, r.text[:300])
