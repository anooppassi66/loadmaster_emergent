# Helper for iteration 474: create/delete TEST_ supervisor under Ravi, reset languages
import os, sys, json, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")


def signin(phone, pin):
    r = requests.post(f"{BASE}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}, timeout=20)
    r.raise_for_status()
    return r.json()


def h(t):
    return {"Authorization": f"Bearer {t}"}


cmd = sys.argv[1]
if cmd == "create":
    ravi = signin("9666505054", "2288")
    r = requests.post(f"{BASE}/api/users", json={"name": "TEST_LangSup474", "phone": "8474474474", "pin": "4455", "role": "supervisor", "createdBy": ravi["id"]}, headers=h(ravi["sessionToken"]), timeout=20)
    print(r.status_code, r.json().get("id"), r.json().get("language"))
elif cmd == "delete":
    ravi = signin("9666505054", "2288")
    r = requests.delete(f"{BASE}/api/users/{sys.argv[2]}", headers=h(ravi["sessionToken"]), timeout=20)
    print(r.status_code, r.text[:100])
elif cmd == "langs":
    for p, pin in [("6363636363", "2288"), ("9666505054", "2288"), ("9000000017", "9017")] + ([("8474474474", "4455")] if len(sys.argv) > 2 else []):
        s = signin(p, pin)
        print(p, s.get("role"), s.get("language"))
elif cmd == "reset":
    for p, pin in [("6363636363", "2288"), ("9666505054", "2288"), ("9000000017", "9017")]:
        s = signin(p, pin)
        r = requests.patch(f"{BASE}/api/me/language", json={"language": "en"}, headers=h(s["sessionToken"]), timeout=20)
        print(p, r.status_code)
