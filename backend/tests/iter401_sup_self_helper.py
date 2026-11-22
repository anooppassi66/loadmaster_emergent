# Iter 401: setup/peek/cleanup TEST_ supervisor (Drivers access ON, monthly salary, attendance, salary pay) under Ravi
import datetime, json, os, random, sys, requests

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE}/api"
F = "/tmp/iter401_sup.json"


def login(phone="9666505054", pin="2288"):
    r = requests.post(f"{API}/signin", json={"phone": phone, "pin": pin, "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    d = r.json()
    return d.get("sessionToken") or d.get("token"), d.get("user", d)


if __name__ == "__main__":
    tok, adm = login()
    H = {"Authorization": f"Bearer {tok}"}
    cmd = sys.argv[1]
    if cmd == "create":
        today = datetime.date.today()
        ym = today.strftime("%Y-%m")
        phone = "9" + str(random.randint(100000000, 999999999))
        s = requests.post(f"{API}/users", json={"name": "TEST_Sup401", "phone": phone, "pin": "5432", "role": "supervisor",
                                                "createdBy": adm["id"],
                                                "permissions": {"canAccessDrivers": True, "canMarkAttendance": True}}, headers=H)
        print("create", s.status_code, s.text[:200])
        s = s.json()
        print("patch salary", requests.patch(f"{API}/users/{s['id']}", json={"monthlySalary": 30000}, headers=H).status_code)
        att = []
        for d, st in ((1, "present"), (2, "present"), (3, "absent"), (4, "half")):
            r = requests.post(f"{API}/attendances", json={"adminId": adm["id"], "driverId": s["id"], "date": f"{ym}-{d:02d}", "status": st}, headers=H)
            print("att", r.status_code, r.text[:120])
            att.append(r.json().get("id"))
        json.dump({"id": s["id"], "phone": phone, "att": att}, open(F, "w"))
        print(json.load(open(F)))
    elif cmd == "pay":
        s = json.load(open(F))
        today = datetime.date.today()
        r = requests.post(f"{API}/supervisor_salaries", json={"adminId": adm["id"], "supervisorId": s["id"], "month": today.strftime("%Y-%m"),
                                                             "amount": 10000, "date": today.isoformat(), "method": "Cash", "note": "TEST_pay"}, headers=H)
        print("pay", r.status_code, r.text[:200])
    elif cmd == "perm":
        s = json.load(open(F))
        on = sys.argv[2] == "on"
        r = requests.patch(f"{API}/users/{s['id']}", json={"permissions": {"canAccessDrivers": on, "canMarkAttendance": on}}, headers=H)
        print("perm", r.status_code, r.text[:300])
    elif cmd == "peek":
        s = json.load(open(F))
        sync = requests.get(f"{API}/sync", headers=H).json()
        print("salaries", [(x["month"], x["amount"], x.get("advanceDeducted")) for x in sync.get("supervisor_salaries", []) if x["supervisorId"] == s["id"]])
        print("att", [(x["date"], x["status"]) for x in sync.get("attendances", []) if x.get("driverId") == s["id"] and not x.get("deleted")])
        u = next((x for x in sync.get("users", []) if x["id"] == s["id"]), {})
        print("monthlySalary", u.get("monthlySalary"), "perms", u.get("permissions"))
        st, _ = login(s["phone"], "5432")
        ss = requests.get(f"{API}/sync", headers={"Authorization": f"Bearer {st}"}).json()
        print("SUP sync att", [(x["date"], x["status"]) for x in ss.get("attendances", []) if x.get("driverId") == s["id"]])
        print("SUP sync sal", [(x["month"], x["amount"]) for x in ss.get("supervisor_salaries", []) if x["supervisorId"] == s["id"]])
        me = next((x for x in ss.get("users", []) if x["id"] == s["id"]), {})
        print("SUP sees own monthlySalary", me.get("monthlySalary"))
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
        print("del user", requests.delete(f"{API}/users/{s['id']}", headers=H).status_code)
