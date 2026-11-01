# Seed/cleanup a TEST_ supervisor under Task admin (New Invoice FAB visibility test). Arg "cleanup" deletes it.
import sys, requests
BASE=open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0].rstrip("/")
j=requests.post(f"{BASE}/api/signin",json={"phone":"6363636363","pin":"2288"}).json();tok=j.get("token") or j.get("sessionToken")
H={"Authorization":f"Bearer {tok}"}
if len(sys.argv)>1:
    for u in requests.get(f"{BASE}/api/users",headers=H).json():
        if u.get("name","").startswith("TEST_"): print("del", requests.delete(f"{BASE}/api/users/{u['id']}",headers=H).status_code)
    sys.exit()
r=requests.post(f"{BASE}/api/users",headers=H,json={"name":"TEST_Sup FAB","phone":"9000077123","pin":"4455","role":"supervisor","adminId":"mvrlsc83-iyunfoj","active":True})
print(r.status_code, r.text[:300])
