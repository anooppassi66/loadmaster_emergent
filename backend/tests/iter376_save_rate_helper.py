# Iter 376 helper: Save New Rate (Add Trip) — setup TEST_MAT, inspect Twins, cleanup
import os, sys, json, uuid, datetime, requests

BASE = None
for line in open('/app/frontend/.env'):
    if line.startswith('EXPO_PUBLIC_BACKEND_URL='):
        BASE = line.split('=', 1)[1].strip().strip('"')
STATE = '/tmp/iter376_state.json'


def login():
    r = requests.post(f"{BASE}/api/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"})
    r.raise_for_status()
    tok = r.json()["sessionToken"]
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    return s


def lst(s, name):
    r = s.get(f"{BASE}/api/{name}")
    r.raise_for_status()
    d = r.json()
    return d if isinstance(d, list) else d.get("items", d)


def main(cmd):
    s = login()
    me = s.get(f"{BASE}/api/me").json() if cmd != "x" else {}
    custs = lst(s, "customers")
    mats = lst(s, "materials")
    twins = [c for c in custs if c.get("name", "").strip().lower().startswith("twins")]
    if cmd == "inspect":
        print("ME", json.dumps({k: me.get(k) for k in ("id", "role", "adminId", "name")} if isinstance(me, dict) else me))
        for c in custs:
            print("CUST", c["id"], repr(c.get("name")), c.get("adminId"), c.get("materialRates"))
        for m in mats:
            print("MAT", m["id"], repr(m.get("name")), m.get("saleRate"), m.get("purchaseRate"), m.get("adminId"))
    elif cmd == "setup":
        admin_id = (me.get("user") or me).get("adminId") or (me.get("user") or me).get("id")
        now = datetime.datetime.utcnow().isoformat() + "Z"
        mid = str(uuid.uuid4())
        body = {"id": mid, "name": "TEST_MAT", "saleRate": 780, "purchaseRate": None,
                "adminId": admin_id, "createdAt": now, "updatedAt": now}
        r = s.post(f"{BASE}/api/materials", json=body)
        print("CREATE", r.status_code, r.text[:300])
        json.dump({"mat_id": r.json().get("id", mid)}, open(STATE, "w"))
    elif cmd == "verify":
        st = json.load(open(STATE))
        for c in twins:
            print("TWINS", c["id"], c.get("materialRates"), "TEST_MAT rate:", (c.get("materialRates") or {}).get(st["mat_id"]))
    elif cmd == "cleanup":
        st = json.load(open(STATE))
        for c in twins:
            r = s.patch(f"{BASE}/api/customers/{c['id']}", json={"materialRates": {}})
            print("PATCH twins", r.status_code, r.json().get("materialRates"))
        r = s.delete(f"{BASE}/api/materials/{st['mat_id']}")
        print("DEL MAT", r.status_code, r.text[:200])
        print("MATS now", [m.get("name") for m in lst(s, "materials")])
        print("TWINS now", [c.get("materialRates") for c in lst(s, "customers") if c.get("name", "").lower().startswith("twins")])




def long_cust(cmd):
    s = login()
    st = json.load(open(STATE))
    if cmd == "mk":
        now = datetime.datetime.utcnow().isoformat() + "Z"
        cid = str(uuid.uuid4())
        body = {"id": cid, "name": "TEST_Sri Venkateswara Constructions and Infra Developers Pvt Ltd",
                "phone": "9000037688", "adminId": "3ae13683-0cc5-44f7-bd6e-45fb36e642ac", "materialRates": {},
                "createdAt": now, "updatedAt": now}
        r = s.post(f"{BASE}/api/customers", json=body)
        print("CREATE CUST", r.status_code, r.text[:200])
        st["cust_id"] = r.json().get("id", cid); json.dump(st, open(STATE, "w"))
    elif cmd == "rm":
        r = s.get(f"{BASE}/api/customers")
        for c in r.json():
            if c["id"] == st.get("cust_id"):
                print("LONG CUST rates before delete", c.get("materialRates"))
        r = s.delete(f"{BASE}/api/customers/{st['cust_id']}")
        print("DEL CUST", r.status_code, r.text[:200])


if __name__ == "__main__":
    (long_cust(sys.argv[2]) if sys.argv[1] == "long" else main(sys.argv[1]))
