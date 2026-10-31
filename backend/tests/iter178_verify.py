# Iteration 178: verify persisted quote/invoice items after accordion UI saves
import requests
BASE = [l.split("=", 1)[1].strip().rstrip("/") for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0]
API = f"{BASE}/api"
u = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20).json()
s = requests.Session(); s.headers.update({"Authorization": f"Bearer {u['sessionToken']}", "X-User-Id": u["id"]})
for q in s.get(f"{API}/quotes", timeout=20).json():
    if q["id"].startswith("TEST_q_acc178") or q.get("number") == "INV-074":
        print(q["id"], q.get("number"), q.get("documentType"), q.get("status"), "total", q.get("total"), "sub", q.get("subTotal"))
        for it in q["items"]:
            print("   ", it.get("name"), it.get("qty"), it.get("rate"), it.get("hsn"), it.get("description"))
