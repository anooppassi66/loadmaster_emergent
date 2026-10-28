# Iteration 124 helper: compute expected Home/Trips/customer load counts for Ravi; create/delete TEST_ direct invoice (2 lines) for Raky
import sys, requests, datetime
def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')
B = _env("/app/frontend/.env", "EXPO_PUBLIC_BACKEND_URL").rstrip("/")
j = requests.post(B + "/api/signin", json={"phone": "9666505054", "pin": "2288"}).json()
H = {"Authorization": "Bearer " + j["sessionToken"]}
RID = j["user"]["id"] if "user" in j else j["id"]
RAKY = "mvrhkqbz-emnml7k"
cmd = sys.argv[1]
if cmd == "stats":
    cust = requests.get(B + "/api/customers", headers=H).json()
    trips = [t for t in requests.get(B + "/api/trips", headers=H).json() if t.get("status") != "draft"]
    quotes = requests.get(B + "/api/quotes", headers=H).json()
    pays = requests.get(B + "/api/payments", headers=H).json()
    inv = [q for q in quotes if q.get("documentType") == "invoice" and q.get("customerId")]
    unin = [t for t in trips if not t.get("invoicedInInvoiceId")]
    cids = {c["id"] for c in cust}
    print("customers", len(cust), "published trips", len(trips), "uninvoiced", len(unin), "invoices(w/cust)", len(inv),
          "all quotes", len(quotes), "invoices w/o cust", len([q for q in quotes if q.get("documentType") == "invoice" and not q.get("customerId")]))
    print("orphan invoices (customer missing):", [q["number"] for q in inv if q["customerId"] not in cids])
    home_trips = len(unin) + sum(len(q.get("items") or []) for q in inv)
    home_debit = sum(float(t.get("amount") or 0) for t in unin) + sum(float(q.get("total") or 0) for q in inv)
    print("HOME tripCount", home_trips, "debit", round(home_debit, 2), "credit", sum(float(p.get("amount") or 0) for p in pays))
    s_cards = 0; s_debit = 0
    for c in cust:
        ct = [t for t in unin if t.get("customerId") == c["id"]]
        ci = [q for q in inv if q["customerId"] == c["id"]]
        n = len(ct) + sum(len(q.get("items") or []) for q in ci)
        d = sum(float(t.get("amount") or 0) for t in ct) + sum(float(q.get("total") or 0) for q in ci)
        s_cards += n; s_debit += d
        if n: print("  card", c["name"], c["id"], "loads", n, "(trips", len(ct), "inv lines", n - len(ct), ") debit", d)
    print("SUM cards loads", s_cards, "debit", round(s_debit, 2))
    linked = {t.get("invoicedInInvoiceId") for t in trips if t.get("invoicedInInvoiceId")}
    month = sys.argv[2] if len(sys.argv) > 2 else datetime.date.today().strftime("%Y-%m")
    direct = [q for q in inv if q["id"] not in linked and (q.get("date") or "")[:7] == month]
    print("month", month, "direct invoice loads", sum(len(q.get("items") or []) for q in direct), [q["number"] for q in direct])
    for q in quotes:
        print("   Q", q["id"], q.get("number"), q.get("documentType"), q.get("customerId"), (q.get("date") or "")[:10], len(q.get("items") or []), q.get("total"), q.get("billToName"))
elif cmd == "mk":
    d = sys.argv[2]
    q = {"id": "test124-inv", "adminId": RID, "billOfSupply": False, "billToName": "Raky", "billToGstin": "NVVVVVBBVBBBBBH",
         "customerId": RAKY, "date": d, "documentType": "invoice", "number": "INV-T124",
         "items": [{"name": "TEST_Sand", "hsn": "25051011", "qty": 1, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5},
                   {"name": "TEST_Metal", "hsn": "25171010", "qty": 1, "rate": 1000, "cgstPct": 2.5, "sgstPct": 2.5}],
         "notes": "TEST_124 invoice", "placeOfSupply": "Telangana (36)", "cgstAmount": 50, "sgstAmount": 50,
         "subTotal": 2000, "total": 2100, "status": "sent", "createdAt": d + "T08:30:00.000Z"}
    r = requests.post(B + "/api/quotes", json=q, headers=H); print("quote", r.status_code, r.text[:200])
elif cmd == "mknocust":
    d = sys.argv[2]
    q = {"id": "test124-inv-nc", "adminId": RID, "billOfSupply": False, "billToName": "TEST_Walkin", "date": d, "documentType": "invoice",
         "number": "INV-T124NC", "items": [{"name": "TEST_Sand", "qty": 1, "rate": 500}], "notes": "TEST_124 nc",
         "subTotal": 500, "total": 500, "status": "sent", "createdAt": d + "T08:30:00.000Z"}
    r = requests.post(B + "/api/quotes", json=q, headers=H); print("quote", r.status_code, r.text[:200])
elif cmd == "clean":
    for qid in ("test124-inv", "test124-inv-nc"):
        print("del", qid, requests.delete(B + f"/api/quotes/{qid}", headers=H).status_code)
