# Iter 351 helper: create/delete a TEST_ supervisor under Ravi for Home smoke test
import os, sys, time, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")
r = requests.post(f"{B}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
A = {"Authorization": f"Bearer {r.get('sessionToken') or r.get('token')}"}
if sys.argv[1] == "create":
    ph = "7" + str(int(time.time()))[-9:]
    u = requests.post(f"{B}/api/users", headers=A, json={"name": "TEST_HomeSup", "phone": ph, "pin": "4321", "role": "supervisor", "createdBy": r["id"]})
    print(u.status_code, ph, u.json().get("id"))
else:
    d = requests.delete(f"{B}/api/users/{sys.argv[2]}", headers=A)
    print(d.status_code, d.text[:120])
