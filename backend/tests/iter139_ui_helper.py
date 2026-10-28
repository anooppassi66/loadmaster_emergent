# Iteration 139 helper: TEST_ customer + trips for purchase-photo UI checks (Ravi tenant)
import sys, json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
cmd = sys.argv[1]
if cmd == "create":
    c = requests.post(B + "/api/customers", headers=H, json={"adminId": j["id"], "name": "TEST_i139_UI", "gstin": ""}).json()
    mats = requests.get(B + "/api/materials", headers=H).json()
    img = "https://picsum.photos/seed/i139a/200/150"
    img2 = "https://picsum.photos/seed/i139b/200/150"
    legacy = requests.post(B + "/api/trips", headers=H, json={"adminId": j["id"], "customerId": c["id"], "materialId": mats[0]["id"],
        "date": "2026-01-15T12:00:00.000Z", "dcNo": "", "quantity": 1, "rate": 100, "amount": 100, "status": "new",
        "billPhoto": img, "royaltyPhoto": img2, "notes": "TEST_i139 legacy"}).json()
    newt = requests.post(B + "/api/trips", headers=H, json={"adminId": j["id"], "customerId": c["id"], "materialId": mats[0]["id"],
        "date": "2026-01-15T12:00:00.000Z", "dcNo": "", "quantity": 0, "rate": 0, "amount": 0, "status": "new", "notes": "TEST_i139 new"}).json()
    print(json.dumps({"c": c["id"], "mat": mats[0]["id"], "matName": mats[0].get("name"), "legacy": legacy["id"], "new": newt["id"]}))
elif cmd == "peek":
    print(requests.get(B + "/api/trips/next-dc", headers=H).json())
elif cmd == "list":
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in sys.argv[2:]:
            pp = t.get("purchasePhotos") or []
            print(t["id"], repr(t.get("dcNo")), t.get("status"), "pp", len(pp), "bill==pp0", bool(pp) and t.get("billPhoto") == pp[0], "roy==pp1", len(pp) > 1 and t.get("royaltyPhoto") == pp[1], "bill?", bool(t.get("billPhoto")), "roy?", bool(t.get("royaltyPhoto")), t.get("deleted"))
elif cmd == "cleanup":
    ids = sys.argv[2:]
    for t in requests.get(B + "/api/trips", headers=H).json():
        if t.get("customerId") in ids and not t.get("deleted"):
            print("del trip", t["id"], requests.delete(B + f"/api/trips/{t['id']}", headers=H).status_code)
    for c in ids:
        print("del cust", c, requests.delete(B + f"/api/customers/{c}", headers=H).status_code)
