# Iter 423 helper: set/restore Ravi business-settings bank fields; list sites/banks
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
u = d.get("user", d)
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}", "X-User-Id": u["id"]}
cmd = sys.argv[1]
F = ["bankName", "bankAccountHolder", "bankAccountNumber", "bankIfsc", "bankBranch"]
if cmd == "set":
    r = requests.patch(f"{API}/business-settings", json={"bankName": "TEST_HDFC Bank", "bankAccountHolder": "TEST_Prasara",
                       "bankAccountNumber": "50100012345678", "bankIfsc": "HDFC0001234", "bankBranch": "TEST_Madhapur"}, headers=H)
    print("set", r.status_code)
elif cmd == "restore":
    r = requests.patch(f"{API}/business-settings", json={k: "" for k in F}, headers=H)
    print("restore", r.status_code)
bs = requests.get(f"{API}/business-settings", headers=H).json()
print("bs", {k: bs.get(k) for k in F})
print("sites", [(x["id"], x["name"]) for x in requests.get(f"{API}/sites", headers=H).json()])
print("banks", json.dumps([{k: x.get(k) for k in ("id", "bankName", "accountNumber", "isPrimary", "ifsc")} for x in requests.get(f"{API}/bank_accounts", headers=H).json()]))
if cmd == "cleanbanks":
    for bid in sys.argv[2:]:
        print("del", bid, requests.delete(f"{API}/bank_accounts/{bid}", headers=H).status_code)
if cmd == "cleansites":
    for sid in sys.argv[2:]:
        print("del site", sid, requests.delete(f"{API}/sites/{sid}", headers=H).status_code)
