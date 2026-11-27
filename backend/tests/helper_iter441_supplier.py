# Helper iter 441: create / delete a TEST_ supplier for Ravi (Supplier Details empty-state + Pay sheet chips test).
import json
import os
import sys

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}
ST = "/tmp/iter441_sup.json"

if sys.argv[1] == "create":
    x = requests.post(f"{API}/customers", headers=H, json={"name": "TEST_Supplier441", "phone": "9000044141", "partyType": "supplier"})
    print(x.status_code, x.text[:300])
    json.dump({"id": x.json()["id"]}, open(ST, "w"))
elif sys.argv[1] == "delete":
    sid = json.load(open(ST))["id"]
    print("delete", requests.delete(f"{API}/customers/{sid}", headers=H).status_code)
    print("get after", requests.get(f"{API}/customers/{sid}", headers=H).status_code)

# customer variant: python helper_iter441_supplier.py ccreate | cdelete
if sys.argv[1] == "ccreate":
    x = requests.post(f"{API}/customers", headers=H, json={"name": "TEST_Customer441", "phone": "9000044142", "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"})
    print(x.status_code, x.json()["id"], x.json().get("adminId"))
    json.dump({"id": x.json()["id"]}, open("/tmp/iter441_cus.json", "w"))
elif sys.argv[1] == "cdelete":
    cid = json.load(open("/tmp/iter441_cus.json"))["id"]
    print("delete", requests.delete(f"{API}/customers/{cid}", headers=H).status_code)
    print("get after", requests.get(f"{API}/customers/{cid}", headers=H).status_code)
