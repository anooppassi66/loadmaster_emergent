# Iteration 343 helper: read-only dump of Ravi's payments (method/note/invoice) for payment meta-line checks
import requests


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


B = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
H = {"Authorization": "Bearer " + j["sessionToken"]}
pays = requests.get(B + "/api/payments", headers=H).json()
custs = {c["id"]: c["name"] for c in requests.get(B + "/api/customers", headers=H).json()}
pays.sort(key=lambda p: (p.get("date") or "", p.get("createdAt") or ""), reverse=True)
print("count", len(pays))
for p in pays[:30]:
    print(p["id"], p.get("date"), custs.get(p.get("customerId")), p.get("customerId"), p.get("amount"), "| method=", repr(p.get("method")), "| note=", repr(p.get("note")), "| inv=", p.get("invoiceId"), p.get("invoiceLabel"), "| rcpt=", p.get("receiptNo"))
qs = requests.get(B + "/api/quotes", headers=H).json()
for q in qs:
    if q.get("documentType") == "invoice":
        print("inv", q["id"], q.get("number"), q.get("customerId"), custs.get(q.get("customerId")), q.get("status"))
