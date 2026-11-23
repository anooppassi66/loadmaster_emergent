"""Iter 405: does deleting a supplier cascade its supplier_purchases? Usage: python iter405_orphan_check.py"""
import os
import uuid
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
sid = "TEST_sup_" + uuid.uuid4().hex[:8]
pid = "TEST_sp_" + uuid.uuid4().hex[:8]
print("sup", s.post(f"{API}/customers", json={"id": sid, "adminId": d["id"], "name": "TEST_Orphan", "partyType": "supplier"}).status_code)
print("sp", s.post(f"{API}/supplier_purchases", json={"id": pid, "adminId": d["id"], "supplierId": sid, "amount": 10, "date": "2026-11-20"}).status_code)
print("del sup", s.delete(f"{API}/customers/{sid}").json())
left = [r for r in s.get(f"{API}/supplier_purchases").json() if r["id"] == pid]
print("orphan supplier_purchase remains:", bool(left))
print("cleanup", s.delete(f"{API}/supplier_purchases/{pid}").status_code)
