# Iteration 164 helper: create/delete TEST_ supervisor under Task admin
import json, random, sys
import requests
from test_iteration_164_invoice_attachments import API

r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
d = r.json()
uid = (d.get("user") or d).get("id")
H = {"Authorization": f"Bearer {d['sessionToken']}", "X-User-Id": uid}
if sys.argv[1] == "create":
    phone = "9" + "".join(str(random.randint(0, 9)) for _ in range(9))
    r = requests.post(f"{API}/users", headers=H, json={"name": "TEST_Sup164", "phone": phone, "pin": "4455",
                                                       "role": "supervisor", "createdBy": uid}, timeout=20)
    print(r.status_code, r.text[:200])
    json.dump({"id": r.json()["id"], "phone": phone}, open("/tmp/iter164_sup.json", "w"))
else:
    s = json.load(open("/tmp/iter164_sup.json"))
    print("del", requests.delete(f"{API}/users/{s['id']}", headers=H, timeout=20).status_code)
