# Helper (iter312 Create Invoice UI polish): create/cleanup TEST_ customers + list/cleanup TEST_ quotes for Task admin
# Usage: python3 iter312_quote_ui_helper.py create|list|cleanup
import os, sys, json, requests
BASE = (os.environ.get("EXPO_BACKEND_URL") or open("/app/frontend/.env").read().split("EXPO_PUBLIC_BACKEND_URL=")[1].split("\n")[0]).rstrip("/")
STATE = "/tmp/iter312_state.json"
r = requests.post(f"{BASE}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
tok = r.json().get("token") or r.json().get("sessionToken")
H = {"Authorization": f"Bearer {tok}"}
ADMIN = "mvrlsc83-iyunfoj"
cmd = sys.argv[1] if len(sys.argv) > 1 else "list"
st = json.load(open(STATE)) if os.path.exists(STATE) else {"customers": [], "quotes_before": []}

if cmd == "create":
    before = [q["id"] for q in requests.get(f"{BASE}/api/quotes", headers=H).json()]
    st["quotes_before"] = before
    for body in [
        {"name": "TEST_GST Net7", "gstin": "36ABCDE1234F1Z5", "customerType": "gst", "creditDays": 7, "adminId": ADMIN},
        {"name": "TEST_GST AP", "gstin": "37ABCDE1234F1Z5", "customerType": "gst", "creditDays": 0, "adminId": ADMIN},
    ]:
        c = requests.post(f"{BASE}/api/customers", json=body, headers=H)
        print("create", c.status_code, c.json().get("id"))
        st["customers"].append(c.json()["id"])
    json.dump(st, open(STATE, "w"))
elif cmd == "list":
    for q in requests.get(f"{BASE}/api/quotes", headers=H).json():
        if q["id"] not in st.get("quotes_before", []):
            print("NEWQ", q["id"], q.get("number"), q.get("documentType"), q.get("status"), q.get("billToName"),
                  "bos", q.get("billOfSupply"), "total", q.get("total"), "notes", repr(q.get("notes")), "po", q.get("poNumber"), "due", q.get("dueDate"))
elif cmd == "cleanup":
    for q in requests.get(f"{BASE}/api/quotes", headers=H).json():
        if q["id"] not in st.get("quotes_before", []) and str(q.get("billToName", "")).startswith("TEST_"):
            print("del quote", q["id"], requests.delete(f"{BASE}/api/quotes/{q['id']}", headers=H).status_code)
    for cid in st["customers"]:
        print("del cust", cid, requests.delete(f"{BASE}/api/customers/{cid}", headers=H).status_code)
    st["customers"] = []
    json.dump(st, open(STATE, "w"))
