import os, sys, json, requests
from datetime import date
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
A=r["id"]; s=requests.Session(); s.headers.update({"Authorization": f"Bearer {r['sessionToken']}"})
if sys.argv[1]=="seed":
    out={}
    for key,body in {"gstNoGstin":{"name":"TEST_319 GstNoGstin","customerType":"gst"},"nonGstWithGstin":{"name":"TEST_319 NonGstWithGstin","customerType":"non_gst","gstin":"36AAAAA0000A1Z5"}}.items():
        c=s.post(f"{BASE}/api/customers",json={**body,"adminId":A,"creditDays":0}).json()
        t=s.post(f"{BASE}/api/trips",json={"adminId":A,"customerId":c["id"],"customerName":body["name"],"date":date.today().isoformat(),"status":"published","amount":3000,"quantity":10,"rate":300,"materialId":"mvrmgm2n-o9jgr9q","materialName":"Robo Sand","vehicleId":"mvrpitdw-pb8l2zj","vehicleNumber":"TS31TA0524"}).json()
        out[key]={"cust":c["id"],"trip":t["id"]}
    json.dump(out,open("/tmp/iter319_mm.json","w")); print(out)
else:
    for k,v in json.load(open("/tmp/iter319_mm.json")).items():
        print(k, s.delete(f"{BASE}/api/trips/{v['trip']}").status_code, s.delete(f"{BASE}/api/customers/{v['cust']}").status_code)
