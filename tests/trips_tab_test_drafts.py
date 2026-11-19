# Create / cleanup TEST_ draft trips for Ravi to verify the Drafts icon badge + list (Trips tab redesign)
import os, sys, json, uuid, requests

BASE = os.environ["BASE_URL"].rstrip("/")
d = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
h = {"Authorization": f"Bearer {d['sessionToken']}"}
admin = d["id"]
ids_file = "/tmp/test_draft_ids.json"

if sys.argv[1] == "create":
    custs = requests.get(f"{BASE}/api/customers", headers=h).json()
    c = [x for x in custs if not x.get("deleted")][0]
    ids = []
    for date in ["2026-10-20T10:00:00.000Z", "2026-09-15T10:00:00.000Z"]:
        tid = "TEST_" + uuid.uuid4().hex[:10]
        body = {"id": tid, "adminId": admin, "customerId": c["id"], "customerName": c["name"], "status": "draft",
                "date": date, "createdAt": date, "createdByUserId": admin, "materialId": "TEST_mat", "materialName": "TEST_mat",
                "purchaseQuantity": 10, "purchaseRate": 100, "quantity": 0, "rate": 0, "amount": 0, "billType": "non_gst"}
        r = requests.post(f"{BASE}/api/trips", headers=h, json=body)
        print("create", r.status_code, r.text[:150])
        ids.append(tid)
    json.dump(ids, open(ids_file, "w"))
else:
    for tid in json.load(open(ids_file)):
        r = requests.delete(f"{BASE}/api/trips/{tid}", headers=h)
        print("delete", tid, r.status_code)
