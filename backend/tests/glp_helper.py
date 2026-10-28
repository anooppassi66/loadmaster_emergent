# Helper for Global Loading Popup UI tests: list/cleanup TEST_GLP data (Ravi tenant)
import os
import sys
import requests

BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288"})
    r.raise_for_status()
    j = r.json()
    return j.get("token") or j.get("sessionToken") or j.get("session", {}).get("token")


def main():
    h = {"Authorization": f"Bearer {token()}"}
    custs = requests.get(f"{BASE}/api/customers", headers=h).json()
    custs = custs if isinstance(custs, list) else custs.get("items", [])
    print("customers:", len(custs), [(c["id"], c["name"]) for c in custs[:5]])
    for entity in ["customers", "payments", "expenses", "trips", "quotes"]:
        r = requests.get(f"{BASE}/api/{entity}", headers=h)
        if r.status_code != 200:
            continue
        items = r.json() if isinstance(r.json(), list) else r.json().get("items", [])
        for it in items:
            blob = str(it)
            if "TEST_GLP" in blob:
                print("TEST item", entity, it.get("id"))
                if "--clean" in sys.argv:
                    d = requests.delete(f"{BASE}/api/{entity}/{it['id']}", headers=h)
                    print("  deleted", d.status_code)


if __name__ == "__main__":
    main()
