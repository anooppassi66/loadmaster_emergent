#!/bin/bash
# Helper: list Ravi's supervisors (id, name, monthlySalary, disabled) via API
U=$(grep EXPO_PUBLIC_BACKEND_URL /app/frontend/.env | cut -d= -f2)
T=$(curl -s -X POST $U/api/signin -H 'Content-Type: application/json' -d '{"phone":"9666505054","pin":"2288"}' | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('token') or d.get('sessionToken') or d.get('session',{}).get('token',''))")
curl -s $U/api/users -H "Authorization: Bearer $T" | python3 -c "
import sys,json
d=json.load(sys.stdin)
d=d if isinstance(d,list) else d.get('items',[])
for u in d:
  if u.get('role')=='supervisor': print(u.get('id'),u.get('name'),u.get('phone'),'salary=',u.get('monthlySalary'),'disabled=',u.get('disabled'),'status=',u.get('status'))
"
