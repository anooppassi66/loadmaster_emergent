import os, requests, collections
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
print("admin", d["id"])
lps = s.get(f"{API}/loading_points").json()
for l in lps:
    if not l.get("deleted"):
        print("LP", l["id"], l.get("name"), "supplierId=", l.get("supplierId"), l.get("adminId"))
trips = s.get(f"{API}/trips").json()
c = collections.Counter(t.get("loadingPointId") for t in trips if not t.get("deleted"))
print("trips by lp", c)
for t in trips:
    if t.get("loadingPointId") and not t.get("deleted"):
        print(" T", t["id"], t.get("loadingPointId"), t.get("status"), t.get("purchaseQuantity"), t.get("quantity"), t.get("purchaseRate"), t.get("costPerUnit"), t.get("materialName"))
        break
print("next serial", s.get(f"{API}/payments/next-serial").text)
custs = [x for x in s.get(f"{API}/customers").json() if not x.get("deleted")]
print("customers", [(x["id"], x["name"], x.get("partyType")) for x in custs][:20])
