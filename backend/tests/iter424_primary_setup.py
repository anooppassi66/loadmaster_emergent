# Iter 424: set up Ravi bank accounts A (primary, also in Business Settings) + B for primary-delete UI test
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
u = d.get("user", d)
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}", "X-User-Id": u["id"]}
for b in requests.get(f"{API}/bank_accounts", headers=H).json():
    if b["bankName"].startswith("TEST_"):
        print("del", b["id"], requests.delete(f"{API}/bank_accounts/{b['id']}", headers=H).status_code)
if sys.argv[1:] == ["clean"]:
    sys.exit()
a = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_SBI", "accountNumber": "11112222333", "holderName": "TEST_A",
                  "ifsc": "SBIN0001234", "branch": "TEST_BrA", "isPrimary": True}, headers=H).json()
b = requests.post(f"{API}/bank_accounts", json={"bankName": "TEST_UCO", "accountNumber": "44445555666", "holderName": "TEST_B",
                  "ifsc": "UCBA0001234", "branch": "TEST_BrB", "isPrimary": False}, headers=H).json()
requests.patch(f"{API}/business-settings", json={"bankName": "TEST_SBI", "bankAccountHolder": "TEST_A", "bankAccountNumber": "11112222333",
               "bankIfsc": "SBIN0001234", "bankBranch": "TEST_BrA"}, headers=H)
print(json.dumps({"A": a["id"], "B": b["id"]}))
