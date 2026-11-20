import os, requests, json
B=os.environ["EXPO_BACKEND_URL"].rstrip("/")
r=requests.post(f"{B}/api/signin",json={"phone":"9666505054","pin":"2288","deviceId":"e2e-test-device-1"}).json()
A={"Authorization":f"Bearer {r.get('token') or r.get('sessionToken')}"}
d=requests.get(f"{B}/api/sync",headers=A).json()
print(type(d), list(d.keys()) if isinstance(d,dict) else len(d))
for k,v in d.items():
    if isinstance(v,list): print(k,len(v), json.dumps(v[0])[:300] if v else "")
    else: print(k, str(v)[:100])
