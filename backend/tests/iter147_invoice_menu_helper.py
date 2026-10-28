# Iteration 147 helper: list invoices (id/number/status) for ⋮ menu UI tests
# NOTE: ids are soft-deleted (tombstoned) on cleanup and cannot be re-created; bump the id suffix each iteration
import json, requests
B = open('/app/frontend/.env').read().split('EXPO_PUBLIC_BACKEND_URL=')[1].split()[0].strip().strip('"')
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {j.get('token') or j.get('sessionToken')}"}
for q in requests.get(B + "/api/quotes", params={"includeVoid": "true", "includeDraft": "true"}, headers=H).json():
    print(json.dumps({k: q.get(k) for k in ("id", "number", "documentType", "status", "voided", "customerId", "billToName", "total")}))
import sys
if len(sys.argv) > 1 and sys.argv[1] == "create":
    src = [q for q in requests.get(B + "/api/quotes", headers=H).json() if q.get("number") == "INV-012"][0]
    d = {k: v for k, v in src.items() if k not in ("_id",)}
    d.update({"id": "test-draft-148", "number": "INV-DRAFT148", "status": "draft", "billToName": "TEST_Draft148", "customerId": None, "tripIds": []})
    r = requests.post(B + "/api/quotes", headers=H, json=d); print(r.status_code, r.text[:200])
if len(sys.argv) > 1 and sys.argv[1] == "cleanup":
    print(requests.delete(B + "/api/quotes/test-draft-148", headers=H).status_code)
