# Iteration 170 seed (POD WhatsApp share): TEST_ customer + trip with POD photos + TEST invoices (draft/sent/paid/void) for Task admin
# usage: python iter164_seed.py seed | cleanup
import base64, io, json, sys, uuid
import requests
from PIL import Image
from test_iteration_164_invoice_attachments import API

STATE = "/tmp/iter170_seed.json"


def png(color):
    b = io.BytesIO()
    Image.new("RGB", (200, 150), color).save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


def login():
    r = requests.post(f"{API}/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"}, timeout=20)
    d = r.json()
    uid = (d.get("user") or d).get("id")
    return {"Authorization": f"Bearer {d['sessionToken']}", "X-User-Id": uid}, uid


def seed():
    H, uid = login()
    mats = requests.get(f"{API}/materials", headers=H, timeout=20).json()
    mat = mats[0]
    cid = "test164c-" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/customers", headers=H, json={"id": cid, "adminId": uid, "name": "TEST_AttCust", "phone": "9000016401"}, timeout=20)
    print("customer", r.status_code, r.text[:150])
    tid = "test164t-" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/trips", headers=H, json={
        "id": tid, "adminId": uid, "customerId": cid, "customerName": "TEST_AttCust", "date": "2026-01-10",
        "materialId": mat["id"], "materialName": mat.get("name"), "status": "completed", "quantity": 1, "rate": 100,
        "amount": 100, "podPhotos": [png("red"), png("blue")], "podPhotoLabels": ["Front", "Back"],
        "unloadingDate": "2026-01-10", "completedAt": "2026-01-10T10:00:00Z"}, timeout=20)
    print("trip", r.status_code, r.text[:150])
    invs = {}
    for st in ["sent", "draft", "paid", "void"]:
        qid = f"test164{st}-" + uuid.uuid4().hex[:6]
        body = {"id": qid, "adminId": uid, "number": f"TEST164{st.upper()}", "documentType": "invoice",
                "status": "paid" if st == "paid" else ("draft" if st == "draft" else "sent"),
                "date": "2026-01-15", "billToName": f"TEST_Att {st}",
                "items": [{"name": "Sand", "qty": 1, "rate": 100}], "subTotal": 100, "total": 100}
        if st == "sent":
            body["customerId"] = cid
            body["billToName"] = "TEST_AttCust"
            body["attachments"] = [png("green")]
        r = requests.post(f"{API}/quotes", headers=H, json=body, timeout=20)
        print("inv", st, r.status_code)
        if st == "void":
            r = requests.patch(f"{API}/quotes/{qid}", headers=H, json={"voided": True, "voidReason": "TEST", "voidedAt": "2026-01-15T00:00:00Z"}, timeout=20)
            print("void patch", r.status_code)
        invs[st] = qid
    r = requests.patch(f"{API}/trips/{tid}", headers=H, json={"invoicedInInvoiceId": invs["sent"]}, timeout=20)
    print("link trip", r.status_code, r.text[:120])
    json.dump({"cid": cid, "tid": tid, "invs": invs}, open(STATE, "w"))
    print(json.dumps({"cid": cid, "tid": tid, "invs": invs}))


def show():
    H, _ = login()
    st = json.load(open(STATE))
    qs = {q["id"]: q for q in requests.get(f"{API}/quotes", headers=H, timeout=30).json()}
    for k, i in st["invs"].items():
        q = qs.get(i)
        print(k, i, "attachments:", len((q or {}).get("attachments") or []), "voided:", (q or {}).get("voided"))


def cleanup():
    H, _ = login()
    st = json.load(open(STATE))
    requests.patch(f"{API}/trips/{st['tid']}", headers=H, json={"invoicedInInvoiceId": None}, timeout=20)
    print("trip del", requests.delete(f"{API}/trips/{st['tid']}", headers=H, timeout=20).status_code)
    for i in st["invs"].values():
        print("inv del", requests.delete(f"{API}/quotes/{i}", headers=H, timeout=20).status_code)
    print("cust del", requests.delete(f"{API}/customers/{st['cid']}", headers=H, timeout=20).status_code)


{"seed": seed, "cleanup": cleanup, "show": show}[sys.argv[1]]()
