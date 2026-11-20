# Iter 345 helper: inspect/setup/cleanup TEST data for Convert-to-GST-Invoice sheet redesign (Ravi admin)
import os, sys, time, json, requests
B = os.environ["EXPO_BACKEND_URL"].rstrip("/")


def login(phone, pin):
    r = requests.post(f"{B}/api/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"}).json()
    return {"Authorization": f"Bearer {r.get('token') or r.get('sessionToken')}"}, (r.get("user") or r)


A, au = login("9666505054", "2288")
cmd = sys.argv[1]
if cmd == "inspect":
    s = requests.get(f"{B}/api/business-settings", headers=A).json()
    print("settings", {k: s.get(k) for k in ("gstRegistered", "invoiceCounter", "bosCounter")})
    print("peek", requests.get(f"{B}/api/business-settings/peek-counters", headers=A).json())
    cs = [x for x in requests.get(f"{B}/api/customers", headers=A).json() if not x.get("deleted")]
    trips = requests.get(f"{B}/api/trips", headers=A).json()
    qs = requests.get(f"{B}/api/quotes", headers=A).json()
    held = set()
    for q in qs:
        for t in (q.get("pendingTripIds") or []) + (q.get("tripIds") or []):
            held.add(t)
    for c in cs:
        un = [t for t in trips if t.get("customerId") == c["id"] and t.get("status") == "completed"
              and not t.get("invoiceId") and not t.get("deleted") and t["id"] not in held]
        print(c["id"], repr(c.get("name")), "gstin=", c.get("gstin"), "gstType=", c.get("gstType") or c.get("customerType"),
              "uninv=", len(un), [(t.get("quantity"), t.get("rate"), t.get("amount")) for t in un][:6])
elif cmd == "create":
    cid = sys.argv[2]
    D, du = login("9000000017", "9017")
    c = next(x for x in requests.get(f"{B}/api/customers", headers=A).json() if x["id"] == cid)
    m = [x for x in requests.get(f"{B}/api/materials", headers=A).json() if not x.get("deleted")][0]
    v = [x for x in requests.get(f"{B}/api/vehicles", headers=A).json() if not x.get("deleted")][0]
    out = []
    for q, r in ((10, 1000), (5.5, 801)):
        p = {"adminId": au.get("adminId") or au["id"], "customerId": cid, "customerName": c.get("name"),
             "materialId": m["id"], "materialName": m.get("name"), "date": time.strftime("%Y-%m-%d"),
             "driverId": du["driverId"], "vehicleId": v["id"], "vehicleNumber": v.get("number") or v.get("vehicleNumber"),
             "loadingPointName": "Loading Point 1", "siteLandmark": "TEST_ConvertSheet",
             "quantity": q, "rate": r, "amount": round(q * r, 2), "status": "completed"}
        t = requests.post(f"{B}/api/trips", headers=A, json=p).json()
        if t.get("status") != "completed":
            requests.patch(f"{B}/api/trips/{t['id']}", headers=A, json={"status": "completed"})
        out.append(t["id"])
    print(json.dumps(out))
elif cmd == "quotes":
    cid = sys.argv[2]
    for q in requests.get(f"{B}/api/quotes", headers=A).json():
        if q.get("customerId") == cid and q.get("createdAt", "") >= sys.argv[3]:
            print(json.dumps({k: q.get(k) for k in ("id", "number", "status", "date", "billOfSupply", "subTotal",
                                                    "cgstAmount", "sgstAmount", "total", "pendingTripIds", "voided")}))
            print("  items", [(i.get("qty"), i.get("rate"), i.get("cgstPct"), i.get("sgstPct")) for i in q.get("items", [])])
elif cmd == "delquote":
    for qid in sys.argv[2:]:
        print("quote", qid, requests.delete(f"{B}/api/quotes/{qid}", headers=A).status_code)
elif cmd == "delete":
    for tid in sys.argv[2:]:
        print("trip", tid, requests.delete(f"{B}/api/trips/{tid}", headers=A).status_code)
elif cmd == "setcounter":
    print(requests.patch(f"{B}/api/business-settings", headers=A,
                         json={sys.argv[2]: int(sys.argv[3])}).status_code)
elif cmd == "mkcust":
    # mkcust <gst|non_gst>
    gst = sys.argv[2] == "gst"
    p = {"id": f"test-cv-{int(time.time()*1000)%10**9}", "adminId": au.get("adminId") or au["id"],
         "name": f"TEST_Convert{'GST' if gst else 'NonGST'}", "phone": "9" + str(int(time.time()))[-9:],
         "gstType": "gst" if gst else "non_gst", "gstin": "36ABCDE1234F1Z5" if gst else "", "creditDays": 15}
    r = requests.post(f"{B}/api/customers", headers=A, json=p)
    print(r.status_code, json.dumps({k: r.json().get(k) for k in ("id", "name", "gstType", "gstin")}))
elif cmd == "delcust":
    for cid in sys.argv[2:]:
        print("cust", cid, requests.delete(f"{B}/api/customers/{cid}", headers=A).status_code)
