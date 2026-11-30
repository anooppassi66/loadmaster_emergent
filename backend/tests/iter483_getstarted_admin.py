# Iteration 483: TEST admin with needsBusinessSetup=true + no data for Get Started card; pass "delete" to remove
import json, uuid, requests, sys
from datetime import datetime, timedelta, timezone
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]

if len(sys.argv) > 1 and sys.argv[1] == "delete":
    d = json.load(open("/tmp/iter483_admin.json"))
    s = requests.post(f"{API}/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"})
    A = {"Authorization": f"Bearer {s.json().get('sessionToken')}"}
    r = requests.delete(f"{API}/users/{d['id']}", headers=A)
    print("delete admin", r.status_code, r.text[:200], "remaining", db.users.count_documents({"id": d["id"]}))
    sys.exit()
tag = uuid.uuid4().hex[:6]
phone = "7" + str(uuid.uuid4().int)[:9]
r = requests.post(f"{API}/users", json={"name": f"TEST_Home_{tag}", "phone": phone, "pin": "4321", "role": "admin",
                  "businessType": "material_supplier", "businessName": f"TEST_HomeBiz_{tag}", "gmail": f"delivered+h{tag}@resend.dev"})
print("create", r.status_code, r.text[:150])
adm = r.json()
now = datetime.now(timezone.utc)
db.users.update_one({"id": adm["id"]}, {"$set": {"status": "active", "subscriptionPlan": "material_supplier_trial",
                    "subscriptionPlanName": "Free Trial", "subscriptionStartAt": now.isoformat(),
                    "subscriptionExpiresAt": (now + timedelta(days=30)).isoformat(),
                    "securityQuestion": "Test?", "securityAnswerHash": "x", "needsBusinessSetup": True}})
json.dump({"id": adm["id"], "phone": phone, "pin": "4321"}, open("/tmp/iter483_admin.json", "w"))
print(open("/tmp/iter483_admin.json").read())
