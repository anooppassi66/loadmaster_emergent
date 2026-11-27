# Helper iter 440: toggle Ramesh upiId (arg=<vpa>|none) and snapshot/diff/delete-new supervisor_ledger rows (slsnap | sldiff [del]).
import os,requests,sys
API=os.environ["EXPO_PUBLIC_BACKEND_URL"]+"/api"
d=requests.post(f"{API}/signin",json={"phone":"9666505054","pin":"2288","deviceId":"e2e-test-device-1"}).json()
H={"Authorization":"Bearer "+(d.get('token') or d.get('sessionToken'))}
DID="mv4yn6ii-042nagj"
if len(sys.argv)>1 and not sys.argv[1].startswith("sl"):
    print(requests.patch(f"{API}/drivers/{DID}",headers=H,json={"upiId":sys.argv[1] if sys.argv[1]!="none" else ""}).status_code)
rows=requests.get(f"{API}/drivers",headers=H).json()
r=[x for x in rows if x["id"]==DID][0]
print({k:r.get(k) for k in ("name","upiId","updatedAt")})
sl=requests.get(f"{API}/supervisor_ledger",headers=H).json()
print("supervisor_ledger", len(sl) if isinstance(sl,list) else sl)
import json
if len(sys.argv)>1 and sys.argv[1]=="slsnap": json.dump([x["id"] for x in sl],open("/tmp/sl440.json","w"))
if len(sys.argv)>1 and sys.argv[1]=="sldiff":
    o=set(json.load(open("/tmp/sl440.json")))
    for x in sl:
        if x["id"] not in o: print("NEW SL",x.get("amount"),x.get("method"),x["id"], requests.delete(f"{API}/supervisor_ledger/{x['id']}",headers=H).status_code if len(sys.argv)>2 else "")
