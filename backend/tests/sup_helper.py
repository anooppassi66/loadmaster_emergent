# Helper: create/delete a TEST_ supervisor under Ravi for UI tests
import os, sys, requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def ravi_token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken") or d


if __name__ == "__main__":
    tok = ravi_token()
    h = {"Authorization": f"Bearer {tok}"}
    if sys.argv[1] == "create":
        r = requests.post(f"{BASE}/api/users", headers=h, json={"name": "TEST_Supgreet", "phone": "9000099871", "pin": "4321", "role": "supervisor"})
        print(r.status_code, r.text[:300])
    else:
        r = requests.delete(f"{BASE}/api/users/{sys.argv[2]}", headers=h)
        print(r.status_code, r.text[:200])
