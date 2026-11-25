# Helper iter 427: create/remove TEST_ bank accounts (with + without cheque photo) and a TEST_ supervisor under Ravi.
import json
import os
import random
import sys

import requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
STATE = "/tmp/iter427_state.json"
JPG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="


def signin(phone, pin):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d, {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}


def create():
    d, H = signin("9666505054", "2288")
    acc1 = "9" + str(random.randint(10**10, 10**11 - 1))
    acc2 = "8" + str(random.randint(10**10, 10**11 - 1))
    a = requests.post(f"{API}/bank_accounts", headers=H, json={"bankName": "TEST_PhotoBank427", "accountNumber": acc1, "holderName": "TEST Holder",
                                                                 "ifsc": "SBIN0000427", "chequePhoto": JPG, "chequeNote": "TEST cheque"}).json()
    b = requests.post(f"{API}/bank_accounts", headers=H, json={"bankName": "TEST_NoPhoto427", "accountNumber": acc2, "ifsc": "HDFC0000427"}).json()
    phone = "9" + str(random.randint(100000000, 999999999))
    s = requests.post(f"{API}/users", headers=H, json={"name": "TEST_Sup427", "phone": phone, "pin": "5432", "role": "supervisor",
                                                      "createdBy": d["id"]}).json()
    st = {"photo": a["id"], "nophoto": b["id"], "sup": s.get("id"), "supPhone": phone}
    json.dump(st, open(STATE, "w"))
    print(st)


def remove():
    st = json.load(open(STATE))
    _, H = signin("9666505054", "2288")
    for k in ("photo", "nophoto"):
        print(k, requests.delete(f"{API}/bank_accounts/{st[k]}", headers=H).status_code)
    if st.get("sup"):
        print("sup", requests.delete(f"{API}/users/{st['sup']}", headers=H).status_code)


if __name__ == "__main__":
    {"create": create, "remove": remove}[sys.argv[1]]()
