import os, sys, json, requests
from datetime import date
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
A=r["id"]; s=requests.Session(); s.headers.update({"Authorization": f"Bearer {r['sessionToken']}"})
CID="88953b4c-5980-4a51-ad43-01abef0b178d"
if sys.argv[1]=="seed":
    ids=[]
    for st in ("loading","new"):
        t=s.post(f"{BASE}/api/trips",json={"adminId":A,"customerId":CID,"customerName":"TEST_319 GstCo","date":date.today().isoformat(),"status":st,"amount":1000,"quantity":10,"rate":100,"materialId":"mvrmgm2n-o9jgr9q","materialName":"Robo Sand","vehicleId":"mvrpitdw-pb8l2zj","vehicleNumber":"TS31TA0524","gstTrip":True})
        print(st,t.status_code,t.json().get("status")); ids.append(t.json()["id"])
    json.dump(ids,open("/tmp/iter319_load.json","w"))
else:
    for i in json.load(open("/tmp/iter319_load.json")): print(s.delete(f"{BASE}/api/trips/{i}").status_code)
