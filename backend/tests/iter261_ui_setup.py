# Iter 261 UI setup: create TEST_ admins (with/without business name) + customer; patch settings; cleanup by id
import os, sys, json, requests, hashlib, secrets
from datetime import datetime, timezone, timedelta
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
BASE = os.environ["EXPO_BACKEND_URL"].rstrip("/")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = "/tmp/iter261_ui.json"


def sa():
    s = requests.Session()
    r = s.post(f"{BASE}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    s.headers.update({"Authorization": f"Bearer {r.json().get('token') or r.json().get('sessionToken')}"})
    return s


def tok_for(uid):
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    db.sessions.insert_one({"tokenHash": hashlib.sha256(raw.encode()).hexdigest(), "uid": uid, "createdAt": now,
                            "expiresAt": now + timedelta(hours=3), "iter261test": True})
    return raw


cmd = sys.argv[1]
s = sa()
if cmd == "create":
    st = {}
    for key, phone, bn in (("a", "7861261001", "TEST_Sri Balaji Stones 261"), ("b", "7861261002", "")):
        body = {"name": f"TEST_UI261{key}", "phone": phone, "pin": "4321", "role": "admin", "status": "active",
                "businessType": "material_supplier"}
        if bn:
            body["businessName"] = bn
        r = s.post(f"{BASE}/api/users", json=body)
        print(key, r.status_code, r.text[:160])
        st[key] = {"id": r.json()["id"], "phone": phone}
    # supervisor under A
    ta = tok_for(st["a"]["id"])
    h = {"Authorization": f"Bearer {ta}"}
    r = requests.post(f"{BASE}/api/users", headers=h, json={"name": "TEST_UI261sup", "phone": "7861261003", "pin": "5678",
                                                             "role": "supervisor", "status": "active"})
    print("sup", r.status_code, r.text[:120])
    st["sup"] = {"id": r.json()["id"], "phone": "7861261003"}
    r = requests.post(f"{BASE}/api/customers", headers=h, json={"name": "TEST_Cust261", "phone": "9000261261",
                                                                 "customerType": "non_gst", "openingBalance": 1000})
    print("cust", r.status_code, r.text[:160])
    st["cust"] = r.json().get("id")
    json.dump(st, open(STATE, "w"))
elif cmd == "patch":
    st = json.load(open(STATE))
    body = json.loads(sys.argv[3])
    r = s.patch(f"{BASE}/api/business-settings", params={"adminId": st[sys.argv[2]]["id"]}, json=body)
    print(r.status_code, {k: (str(r.json().get(k))[:30]) for k in body})
elif cmd == "get":
    st = json.load(open(STATE))
    r = s.get(f"{BASE}/api/business-settings", params={"adminId": st[sys.argv[2]]["id"]}).json()
    print({k: str(r.get(k))[:30] for k in ("businessName", "address", "gstin", "phone", "logo", "bankAccountNumber", "bankIfsc", "signature", "gstRegistered")})
elif cmd == "cleanup":
    st = json.load(open(STATE))
    ta = tok_for(st["a"]["id"])
    if st.get("cust"):
        print("cust del", requests.delete(f"{BASE}/api/customers/{st['cust']}", headers={"Authorization": f"Bearer {ta}"}).status_code)
    for k in ("sup", "a", "b"):
        uid = st[k]["id"]
        print(k, s.delete(f"{BASE}/api/users/{uid}").status_code, db.business_settings.find_one({"_id": uid}, {"_id": 1}))
    print("sessions", db.sessions.delete_many({"iter261test": True}).deleted_count)
