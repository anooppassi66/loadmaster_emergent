# Iter 353: create / delete a TEST_ supervisor under Admin Ravi for Home Quick Actions visual regression
import json, os, random, sys, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://customer-trips.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"


def login():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken"), d.get("user", d)


if __name__ == "__main__":
    tok, adm = login()
    H = {"Authorization": f"Bearer {tok}"}
    if sys.argv[1] == "create":
        phone = "9" + str(random.randint(100000000, 999999999))
        r = requests.post(f"{API}/users", json={"name": "TEST_Sup353", "phone": phone, "pin": "5432",
                                                "role": "supervisor", "createdBy": adm.get("id")}, headers=H)
        print(r.status_code, r.text[:300])
        json.dump({"id": r.json().get("id"), "phone": phone}, open("/tmp/iter353_sup.json", "w"))
    else:
        s = json.load(open("/tmp/iter353_sup.json"))
        r = requests.delete(f"{API}/users/{s['id']}", headers=H)
        print("delete", r.status_code, r.text[:200])
