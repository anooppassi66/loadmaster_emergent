"""Iter 404 helper: create/inspect/delete TEST_ purchase bills for Ravi. Usage: python iter404_helper.py [legacy|show|delete <id>...]"""
import os
import sys
import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
s = requests.Session()
d = s.post(f"{API}/signin", json={"phone": "9666505054", "pin": "2288", "deviceId": "e2e-test-device-1"}).json()
s.headers["Authorization"] = f"Bearer {d['sessionToken']}"
cmd = sys.argv[1]
if cmd == "legacy":
    r = s.post(f"{API}/purchase_bills", json={"id": "TEST_legacy404", "adminId": d["id"], "sellerName": "TEST_LegacyVendor",
                                              "invoiceNo": "LEG-404", "invoiceDate": "10-11-2026", "taxableAmount": 800,
                                              "totalAmount": 944, "gstr2bStatus": "pending", "returnStatus": "pending"})
    # strip invoiceStatus/category to mimic a true legacy row
    print(r.status_code)
elif cmd == "show":
    for b in s.get(f"{API}/purchase_bills").json():
        if str(b.get("sellerName", "")).startswith("TEST_") or str(b.get("id")).startswith("TEST_"):
            print({k: b.get(k) for k in ("id", "sellerName", "supplierId", "category", "vehicleId", "paidDate", "invoiceStatus",
                                         "invoiceNo", "invoiceDate", "taxableAmount", "totalAmount", "returnStatus", "sellerGstin")})
elif cmd == "delete":
    for i in sys.argv[2:]:
        print(i, s.delete(f"{API}/purchase_bills/{i}").status_code)
