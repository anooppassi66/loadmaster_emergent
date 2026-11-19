# Business settings snapshot / restore / compare helper for Task admin (UI tests)
import json, os, sys, requests

BASE = None
for line in open("/app/frontend/.env"):
    if line.startswith("EXPO_PUBLIC_BACKEND_URL"):
        BASE = line.split("=", 1)[1].strip().strip('"').rstrip("/")
SNAP = "/tmp/bs_original.json"
KEYS = ["logo", "signature", "address", "gstin", "gstRegistered", "phone", "email", "bankName",
        "bankAccountHolder", "bankAccountNumber", "bankIfsc", "bankBranch", "ewbIntraThreshold"]


def token():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken") or d.get("session", {}).get("token")


def get(h):
    r = requests.get(f"{BASE}/api/business-settings", headers=h)
    r.raise_for_status()
    return r.json()


if __name__ == "__main__":
    h = {"Authorization": f"Bearer {token()}"}
    cmd = sys.argv[1]
    if cmd == "snap":
        s = get(h)
        if not os.path.exists(SNAP):
            json.dump({k: s.get(k) for k in KEYS}, open(SNAP, "w"))
        print({k: (str(s.get(k))[:40]) for k in KEYS})
    elif cmd == "show":
        s = get(h)
        print({k: (str(s.get(k))[:40]) for k in KEYS}, "logo_len", len(s.get("logo") or ""))
    elif cmd == "diff":
        s = get(h); o = json.load(open(SNAP))
        print({k: (str(o.get(k))[:30], str(s.get(k))[:30]) for k in KEYS if o.get(k) != s.get(k)} or "NO DIFF")
    elif cmd == "restore":
        o = json.load(open(SNAP))
        r = requests.patch(f"{BASE}/api/business-settings", headers=h, json={k: v for k, v in o.items() if v is not None})
        print(r.status_code, r.text[:200])
