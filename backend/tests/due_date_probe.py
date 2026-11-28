# Probe: find Task's customers with creditDays and invoices with dueDate (read-only)
import os, requests
B = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
tok = j.get("token") or j.get("sessionToken")
print("keys", list(j.keys()))
H = {"Authorization": f"Bearer {tok}"}
cs = requests.get(B + "/api/customers", headers=H).json()
cs = cs if isinstance(cs, list) else cs.get("items", cs)
for c in cs:
    if c.get("creditDays"):
        print("CUST", c.get("id"), c.get("name"), c.get("creditDays"))
for path in ["/api/quotes?type=invoice", "/api/invoices", "/api/quotes"]:
    r = requests.get(B + path, headers=H)
    print(path, r.status_code)
    if r.ok:
        d = r.json()
        d = d if isinstance(d, list) else d.get("items", [])
        for q in d[:200]:
            if q.get("dueDate"):
                print("DOC", q.get("id"), q.get("type"), q.get("number"), q.get("date"), q.get("dueDate"), q.get("customerId"))
        break
