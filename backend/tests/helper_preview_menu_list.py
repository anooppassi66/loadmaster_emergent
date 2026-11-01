# Helper (iteration 203): list Task's invoices/quotes with status for ⋮ Preview menu tests
import requests
BASE = open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0].rstrip("/")
tok = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"}).json()
tok = tok.get("token") or tok.get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
print("TOKEN", tok)
qs = requests.get(f"{BASE}/api/quotes", headers=H).json()
for q in qs:
    print(q["id"], "|", q.get("documentType"), "|", q.get("number"), "|", q.get("status"), "| voided", q.get("voided"),
          "|", q.get("billToName"), "|", q.get("total"), "| cust", q.get("customerId"), "|", q.get("createdAt", "")[:19])
