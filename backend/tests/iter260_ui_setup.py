# Iter 260 UI setup: super admin creates a TEST_ admin with businessName only (create) / deletes it (cleanup)
import os, sys, json, requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
BASE = os.environ["EXPO_BACKEND_URL"].rstrip("/")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = "/tmp/iter260_ui.json"


def sa():
    s = requests.Session()
    r = s.post(f"{BASE}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    tok = r.json().get("token") or r.json().get("sessionToken")
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


cmd = sys.argv[1]
s = sa()
if cmd == "create":
    phone = "7860260001"
    r = s.post(f"{BASE}/api/users", json={"name": "TEST_UI260", "phone": phone, "pin": "4321", "role": "admin",
                                          "status": "active", "businessName": "TEST_Sri Balaji Stones", "businessType": "material_supplier"})
    print(r.status_code, r.text[:200])
    json.dump({"id": r.json()["id"], "phone": phone}, open(STATE, "w"))
elif cmd == "patch":
    st = json.load(open(STATE))
    body = json.loads(sys.argv[2])
    r = s.patch(f"{BASE}/api/business-settings", params={"adminId": st["id"]}, json=body)
    print(r.status_code, {k: r.json().get(k) for k in body})
elif cmd == "cleanup":
    st = json.load(open(STATE))
    print(s.delete(f"{BASE}/api/users/{st['id']}").status_code, db.business_settings.find_one({"_id": st["id"]}))
