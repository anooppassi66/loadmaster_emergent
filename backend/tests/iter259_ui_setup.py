# Iter 259 UI setup: super admin creates TEST_ admins (create) / deletes them + their settings rows (cleanup)
import os, sys, json, requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
BASE = os.environ["EXPO_BACKEND_URL"].rstrip("/")
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = "/tmp/iter259_ui.json"


def sa():
    s = requests.Session()
    r = s.post(f"{BASE}/api/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    tok = r.json().get("token") or r.json().get("sessionToken")
    s.headers.update({"Authorization": f"Bearer {tok}"})
    return s


cmd = sys.argv[1]
s = sa()
if cmd == "create":
    out = []
    for btype, phone in (("material_supplier", "7859259001"), ("vehicle_owner", "7859259002")):
        r = s.post(f"{BASE}/api/users", json={"name": f"TEST_UI_{btype}", "phone": phone, "pin": "4321", "role": "admin",
                                              "status": "active", "businessName": f"TEST_UIBiz_{btype}", "businessType": btype})
        print(r.status_code, r.text[:200])
        out.append({"id": r.json()["id"], "phone": phone, "btype": btype})
    json.dump(out, open(STATE, "w"))
elif cmd == "complete":
    # PATCH address + gstin for the given admin (super admin scoped)
    uid = sys.argv[2]
    r = s.patch(f"{BASE}/api/business-settings", params={"adminId": uid}, json={"address": "TEST_ UI addr", "gstin": "36ABCDE1234F1Z5"})
    print(r.status_code, {k: r.json().get(k) for k in ("businessName", "address", "gstin")})
elif cmd == "cleanup":
    for u in json.load(open(STATE)):
        print(s.delete(f"{BASE}/api/users/{u['id']}").status_code, db.business_settings.delete_one({"_id": u["id"]}).deleted_count)
