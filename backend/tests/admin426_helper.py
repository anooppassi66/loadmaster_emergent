# Helper iter 426: create / inspect / remove a TEST_ admin (brand-new, no bank rows ever) for first-time import check.
import os, sys, json, requests
from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
PHONE, PIN = "9555500426", "4260"
STATE = "/tmp/admin426.json"


def signin(phone, pin):
    d = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}, d


cmd = sys.argv[1]
if cmd == "create":
    SA, _ = signin("9666888937", "1111")
    r = requests.post(f"{API}/users", headers=SA, json={"name": "TEST_Admin426", "phone": PHONE, "pin": PIN, "role": "admin",
        "createdBy": "s1", "businessName": "TEST Biz 426", "businessType": "both", "gmail": "test_426_a@example.com", "status": "active"})
    print("create", r.status_code, r.text[:200])
    uid = r.json()["id"]
    json.dump({"id": uid}, open(STATE, "w"))
    s = requests.post(f"{API}/users/{uid}/subscription", headers=SA, json={"action": "assign", "plan": "six_months", "reason": "TEST"})
    print("sub", s.status_code, s.text[:150])
    H, d = signin(PHONE, PIN)
    print("signin keys", list(d.keys())[:8])
    p = requests.patch(f"{API}/business-settings", headers=H, params={"adminId": uid}, json={"bankName": "TEST_AXIS426",
        "bankAccountHolder": "TEST A", "bankAccountNumber": "91942600001", "bankIfsc": "UTIB0000426", "bankBranch": "B"})
    print("bs", p.status_code)
elif cmd == "state":
    uid = json.load(open(STATE))["id"]
    H, _ = signin(PHONE, PIN)
    print("banks", [(b["id"], b.get("bankName")) for b in requests.get(f"{API}/bank_accounts", headers=H).json()])
    print("incl deleted", [(b["id"], b.get("deleted")) for b in requests.get(f"{API}/bank_accounts?includeDeleted=1", headers=H).json()])
elif cmd == "remove":
    uid = json.load(open(STATE))["id"]
    print("banks", db.bank_accounts.delete_many({"adminId": uid}).deleted_count)
    print("bs", db.business_settings.delete_many({"adminId": uid}).deleted_count)
    print("subs", db.subscription_history.delete_many({"userId": uid}).deleted_count)
    print("trial", db.trial_registry.delete_many({"userId": uid}).deleted_count)
    print("sessions", db.sessions.delete_many({"userId": uid}).deleted_count)
    print("user", db.users.delete_one({"id": uid}).deleted_count)
