# Iteration 492: PATCH adminId=Task on the seeded TEST_ draft-ledger customer + quotes (POST leaves adminId null).
import os, json, requests
BASE = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288"}); r.raise_for_status()
h = {"Authorization": "Bearer " + r.json()["sessionToken"]}
st = json.load(open("/tmp/draft_ledger_ids.json"))
r = requests.patch(f"{BASE}/api/customers/{st['customer']}", json={"adminId": "mvrlsc83-iyunfoj"}, headers=h)
print("cust", r.status_code, r.json().get("adminId") if r.ok else r.text[:200])
for q in st["quotes"]:
    r = requests.patch(f"{BASE}/api/quotes/{q}", json={"adminId": "mvrlsc83-iyunfoj"}, headers=h)
    print("quote", q, r.status_code, r.json().get("adminId") if r.ok else r.text[:200])
