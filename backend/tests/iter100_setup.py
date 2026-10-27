# Iteration 100 setup: create TEST_ material_supplier admin + supervisor + customer + material
import json, uuid, sys, requests
from datetime import datetime, timedelta, timezone
from pymongo import MongoClient

BASE = [l.split("=", 1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0].rstrip("/")
API = f"{BASE}/api"
env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]


def ph():
    return "7" + str(uuid.uuid4().int)[:9]


sa = requests.post(f"{API}/signin", json={"phone": "9666888937", "pin": "1111", "deviceId": "e2e-test-device-1"}).json()
SA = {"Authorization": f"Bearer {sa['sessionToken']}"}
tag = uuid.uuid4().hex[:6]
adm_phone = ph()
body = {"name": f"TEST_MS_{tag}", "phone": adm_phone, "pin": "4321", "role": "admin",
        "businessType": "material_supplier", "businessName": f"TEST_MSBiz_{tag}",
        "gmail": f"delivered+ms{tag}@resend.dev"}
r = requests.post(f"{API}/users", json=body)
print("anon create", r.status_code, r.text[:300])
adm = r.json()
now = datetime.now(timezone.utc)
db.users.update_one({"id": adm["id"]}, {"$set": {"status": "active", "subscriptionPlan": "material_supplier_trial",
                    "subscriptionPlanName": "Free Trial", "subscriptionStartAt": now.isoformat(),
                    "subscriptionExpiresAt": (now + timedelta(days=30)).isoformat()}})
s = requests.post(f"{API}/signin", json={"phone": adm_phone, "pin": "4321"})
print("admin signin", s.status_code, s.text[:400])
tok = s.json().get("sessionToken")
A = {"Authorization": f"Bearer {tok}"}
sup_phone = ph()
r = requests.post(f"{API}/users", json={"name": f"TEST_MSSup_{tag}", "phone": sup_phone, "pin": "5432",
                  "role": "supervisor", "createdBy": adm["id"]}, headers=A)
print("sup", r.status_code, r.text[:300])
sup = r.json()
c = requests.post(f"{API}/customers", json={"name": f"TEST_Cust_{tag}", "phone": ph()}, headers=A)
print("cust", c.status_code, c.text[:200])
m = requests.post(f"{API}/materials", json={"name": f"TEST_Mat_{tag}", "unit": "ton"}, headers=A)
print("mat", m.status_code, m.text[:200])
out = {"admin": {"id": adm["id"], "phone": adm_phone, "pin": "4321"},
       "sup": {"id": sup.get("id"), "phone": sup_phone, "pin": "5432"},
       "cust": c.json().get("id"), "mat": m.json().get("id"), "tag": tag}
json.dump(out, open("/tmp/iter100.json", "w"))
print(out)
