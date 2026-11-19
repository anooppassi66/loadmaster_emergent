# Create / delete a TEST_ supervisor under Ravi for the Trips tab supervisor-default (drafts) check
import os, sys, json, requests

BASE = os.environ["BASE_URL"].rstrip("/")
d = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
h = {"Authorization": f"Bearer {d['sessionToken']}"}
f = "/tmp/test_sup.json"
if sys.argv[1] == "create":
    body = {"name": "TEST_Sup Trips", "phone": "9555512399", "pin": "4321", "role": "supervisor", "createdBy": d["id"]}
    r = requests.post(f"{BASE}/api/users", headers=h, json=body)
    print("create", r.status_code, r.text[:200])
    if r.ok:
        json.dump({"id": r.json()["id"]}, open(f, "w"))
        s = requests.post(f"{BASE}/api/signin", json={"phone": "9555512399", "pin": "4321", "deviceId": "e2e-test-device-1"})
        print("sup signin", s.status_code, s.text[:150])
elif sys.argv[1] == "delete":
    uid = json.load(open(f))["id"]
    r = requests.delete(f"{BASE}/api/users/{uid}", headers=h)
    print("delete", uid, r.status_code, r.text[:100])

# "draft": create one TEST_ draft trip owned by the TEST_ supervisor (deleted via `trips_tab_test_drafts.py delete`)
if sys.argv[1] == "draft":
    s = requests.post(f"{BASE}/api/signin", json={"phone": "9555512399", "pin": "4321", "deviceId": "e2e-test-device-1"}).json()
    sh = {"Authorization": f"Bearer {s['sessionToken']}"}
    ids = json.load(open("/tmp/test_draft_ids.json"))
    tr = {"customerId": "mvlxy911-bn785vg"}
    tid = "TEST_sup_draft1"
    body = {"id": tid, "adminId": d["id"], "customerId": tr["customerId"], "status": "draft", "date": "2026-10-21T10:00:00.000Z",
            "createdByUserId": s["id"], "materialId": "TEST_mat", "materialName": "TEST_mat", "purchaseQuantity": 5, "purchaseRate": 200}
    r = requests.post(f"{BASE}/api/trips", headers=sh, json=body)
    print("sup draft", r.status_code, r.text[:120])
    if r.ok:
        ids.append(tid); json.dump(ids, open("/tmp/test_draft_ids.json", "w"))
