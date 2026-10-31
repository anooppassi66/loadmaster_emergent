# Iteration 178: seed / cleanup for quote accordion UI tests (TEST_ data). Usage: python iter178_accordion_seed.py seed|cleanup
import sys, json, requests

BASE = ""
for line in open("/app/frontend/.env"):
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BASE = line.split("=", 1)[1].strip().strip('"').rstrip("/")
API = f"{BASE}/api"
r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"}, timeout=20)
u = r.json()
s = requests.Session()
s.headers.update({"Authorization": f"Bearer {u['sessionToken']}", "X-User-Id": u["id"]})
adm = u.get("adminId") or u["id"]

if sys.argv[1] == "seed":
    s.post(f"{API}/materials", json={"id": "TEST_mat_acc178", "name": "TEST_Blue Metal 20mm", "hsn": "2517",
                                     "description": "20mm Blue Metal - Washed", "adminId": adm}, timeout=20)
    def item(n, q, rt):
        return {"name": n, "hsn": "2505", "qty": q, "rate": rt, "cgstPct": 2.5, "sgstPct": 2.5}
    for qid, items in [("TEST_q_acc178_multi", [item("River Sand", 2, 1000), item("Red Brick", 3, 500), item("Cement OPC", 4, 400)]),
                       ("TEST_q_acc178_one", [item("River Sand", 1, 1000)])]:
        sub = sum(i["qty"] * i["rate"] for i in items)
        s.delete(f"{API}/quotes/{qid}", timeout=20)
        rr = s.post(f"{API}/quotes", json={"id": qid, "adminId": adm, "number": "TEST-QT-" + qid[-5:], "documentType": "quote",
                                           "date": "2026-01-15", "billToName": "TEST_Customer", "items": items,
                                           "subTotal": sub, "cgstAmount": sub * .025, "sgstAmount": sub * .025, "total": sub * 1.05}, timeout=20)
        print(qid, rr.status_code)
    print(json.dumps({"token": u["sessionToken"], "user": {k: u[k] for k in u if k != "pin"}})[:200])
else:
    for q in s.get(f"{API}/quotes", timeout=20).json():
        if str(q.get("id", "")).startswith("TEST_") or str(q.get("billToName", "")).startswith("TEST_"):
            print("del quote", q["id"], s.delete(f"{API}/quotes/{q['id']}", timeout=20).status_code)
    for m in s.get(f"{API}/materials", timeout=20).json():
        if str(m.get("id", "")).startswith("TEST_mat_acc178"):
            print("del mat", m["id"], s.delete(f"{API}/materials/{m['id']}", timeout=20).status_code)
