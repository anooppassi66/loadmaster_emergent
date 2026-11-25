# Iter 423: create / delete a TEST_ supervisor under Ravi for UI tests
import os, sys, random, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
u = d.get("user", d); H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}", "X-User-Id": u["id"]}
if sys.argv[1] == "create":
    phone = "9" + str(random.randint(100000000, 999999999))
    r = requests.post(f"{API}/users", json={"name": "TEST_SupUI423", "phone": phone, "pin": "5432", "role": "supervisor", "createdBy": u["id"]}, headers=H)
    print(r.status_code, r.json().get("id"), phone)
else:
    print(requests.delete(f"{API}/users/{sys.argv[2]}", headers=H).status_code)
