# Helper: print Ravi's Notes state (sites, bank accounts incl. deleted, business settings bank fields). Optional arg 'clear' clears bank fields; 'setbank' sets TEST bank.
import os, sys, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
d = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": f"Bearer {d.get('token') or d.get('sessionToken')}"}
uid = d.get("user", d).get("id")
print("uid", uid)
print("sites", [(s["id"], s["name"]) for s in requests.get(f"{API}/sites", headers=H).json()])
print("banks", [(b["id"], b.get("bankName")) for b in requests.get(f"{API}/bank_accounts", headers=H).json()])
print("banks incl deleted count", len(requests.get(f"{API}/bank_accounts?includeDeleted=1", headers=H).json()))
r = requests.get(f"{API}/business-settings", headers=H, params={"adminId": uid})
print("bs status", r.status_code)
bs = r.json() if r.ok else {}
print("bs bank", {k: v for k, v in (bs or {}).items() if k.startswith("bank")})
if len(sys.argv) > 1 and sys.argv[1] in ("clear", "setbank"):
    vals = ({"bankName": "", "bankAccountHolder": "", "bankAccountNumber": "", "bankIfsc": "", "bankBranch": ""}
            if sys.argv[1] == "clear" else
            {"bankName": "TEST_HDFC426", "bankAccountHolder": "TEST Ravi", "bankAccountNumber": "50100426426426",
             "bankIfsc": "HDFC0000426", "bankBranch": "TEST Branch"})
    p = requests.patch(f"{API}/business-settings", headers=H, params={"adminId": uid}, json=vals)
    print("patch", p.status_code, p.text[:200])
