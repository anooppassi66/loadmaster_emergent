# Helper for iteration 240: set/clear/get Task's business signature (usage: set|clear|get)
import os, sys, json, requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
SIG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="

s = requests.Session()
r = s.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
s.headers.update({"Authorization": f"Bearer {tok}"})
cmd = sys.argv[1]
if cmd == "set":
    print(s.patch(f"{BASE_URL}/api/business-settings", json={"signature": SIG}).status_code)
elif cmd == "clear":
    print(s.patch(f"{BASE_URL}/api/business-settings", json={"signature": ""}).status_code)
elif cmd == "branch":
    print(s.patch(f"{BASE_URL}/api/business-settings", json={"bankBranch": sys.argv[2]}).status_code)
g = s.get(f"{BASE_URL}/api/business-settings").json()
print(json.dumps({"sigLen": len(g.get("signature") or ""), "sigPrefix": (g.get("signature") or "")[:30], "bankBranch": g.get("bankBranch")}))
