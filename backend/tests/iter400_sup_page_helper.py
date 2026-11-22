# Iter 400: setup/cleanup TEST_ supervisor (+ advance + 2 trips) under Ravi for Supervisor page UI test
import datetime, json, os, random, sys, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
F = "/tmp/iter400_sup.json"


def login():
    r = requests.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288"})
    r.raise_for_status()
    d = r.json()
    return d.get("token") or d.get("sessionToken"), d.get("user", d)


if __name__ == "__main__":
    tok, adm = login()
    H = {"Authorization": f"Bearer {tok}"}
    if sys.argv[1] == "create":
        today = datetime.date.today().isoformat()
        phone = "9" + str(random.randint(100000000, 999999999))
        s = requests.post(f"{API}/users", json={"name": "TEST_Sup400", "phone": phone, "pin": "5432",
                                                "role": "supervisor", "createdBy": adm["id"]}, headers=H).json()
        led = requests.post(f"{API}/supervisor_ledger", json={"adminId": adm["id"], "supervisorId": s["id"], "type": "advance",
                                                               "amount": 5000, "date": today, "note": "TEST_adv"}, headers=H).json()
        cust = requests.get(f"{API}/customers", headers=H).json()[0]["id"]
        trips = []
        for st in ("draft", "completed"):
            t = requests.post(f"{API}/trips", json={"adminId": adm["id"], "customerId": cust, "date": today, "status": st,
                                                    "createdByUserId": s["id"], "createdByName": "TEST_Sup400"}, headers=H)
            print("trip", st, t.status_code, t.text[:150])
            trips.append(t.json().get("id"))
        json.dump({"id": s["id"], "phone": phone, "ledger": [led["id"]], "trips": trips}, open(F, "w"))
        print(json.load(open(F)))
    elif sys.argv[1] == "peek":
        s = json.load(open(F))
        sync = requests.get(f"{API}/sync", headers=H).json()
        print("salaries", [x for x in sync.get("supervisor_salaries", []) if x["supervisorId"] == s["id"]])
        print("ledger", [(x["type"], x["amount"], x.get("note"), x.get("paymentMethod")) for x in sync.get("supervisor_ledger", []) if x["supervisorId"] == s["id"] and not x.get("deleted")])
        print("att", [(x["date"], x["status"]) for x in sync.get("attendances", []) if x.get("driverId") == s["id"] and not x.get("deleted")])
        u = next((x for x in sync.get("users", []) if x["id"] == s["id"]), {})
        print("monthlySalary", u.get("monthlySalary"))
    else:
        s = json.load(open(F))
        sync = requests.get(f"{API}/sync", headers=H).json()
        for x in sync.get("supervisor_salaries", []):
            if x["supervisorId"] == s["id"]:
                print("del sal", requests.delete(f"{API}/supervisor_salaries/{x['id']}", headers=H).status_code)
        for x in sync.get("supervisor_ledger", []):
            if x["supervisorId"] == s["id"]:
                print("del led", requests.delete(f"{API}/supervisor_ledger/{x['id']}", headers=H).status_code)
        for x in sync.get("attendances", []):
            if x.get("driverId") == s["id"]:
                print("del att", requests.delete(f"{API}/attendances/{x['id']}", headers=H).status_code)
        for t in s["trips"]:
            print("del trip", requests.delete(f"{API}/trips/{t}", headers=H).status_code)
        print("del user", requests.delete(f"{API}/users/{s['id']}", headers=H).status_code)
