# Iteration 45 seed: draft trips + bhattas for Approve-bhatta UI testing.
# Creates (all under Admin Ravi's tenant scope) and prints a manifest JSON.
import json
import os
import sys
import uuid
from datetime import datetime, timezone

import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://customer-trips.preview.emergentagent.com").rstrip("/")
ADMIN_ID = "3ae13683-0cc5-44f7-bd6e-45fb36e642ac"  # Ravi
PANDU = "muevs7yb-rvmg5kj"
CUSTOMER = "mu6m61i5-6lbmz49"  # Lakescap
MATERIAL = "mtwjs5lg-bfzvv52"  # M.Sand
VEHICLE = "mu8pkeh7-c9l2ezi"   # TS08UJ7417

TODAY = datetime.now(timezone.utc).strftime("%Y-%m-%d")
TODAY_ISO = f"{TODAY}T00:00:00.000Z"
# 1x1 transparent png so approve-form billPhoto validation passes
BILL = ("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4"
        "2mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


def uid():
    return str(uuid.uuid4())


def post(path, payload):
    r = requests.post(f"{BASE_URL}{path}", json=payload, timeout=30)
    r.raise_for_status()
    return r.json()


def main():
    now = datetime.now(timezone.utc).isoformat()
    # 1) Second TEST driver in Ravi's tenant
    drv_b = post("/api/drivers", {
        "id": uid(), "adminId": ADMIN_ID, "name": "TEST_ApprDrvB", "phone": "",
        "driverType": "salaried", "monthlySalary": 0, "dailyRent": 0,
        "dutyType": "day", "createdAt": now, "updatedAt": now,
    })
    # 2) Same-date (today) bhatta for Pandu — should win on Approve of T1
    bh_pandu = post("/api/driver_bhattas", {
        "id": uid(), "adminId": ADMIN_ID, "driverId": PANDU, "date": TODAY,
        "amount": 555, "status": "pending", "tripId": None,
        "note": "TEST_it45 same-day", "paidAt": None,
        "createdAt": now, "updatedAt": now,
    })
    # 3) Bhatta for driver B
    bh_b = post("/api/driver_bhattas", {
        "id": uid(), "adminId": ADMIN_ID, "driverId": drv_b["id"], "date": TODAY,
        "amount": 777, "status": "pending", "tripId": None,
        "note": "TEST_it45 driverB", "paidAt": None,
        "createdAt": now, "updatedAt": now,
    })

    def draft(dc):
        return {
            "id": uid(), "adminId": ADMIN_ID, "customerId": CUSTOMER,
            "customerName": "Lakescap", "date": TODAY_ISO, "dcNo": dc,
            "billPhoto": BILL, "siteLandmark": "TEST It45 Site",
            "materialId": MATERIAL, "materialName": "M.Sand",
            "vehicleId": VEHICLE, "vehicleNumber": "TS08UJ7417",
            "driverId": PANDU, "driverName": "Pandu",
            "quantity": 0, "rate": 0, "amount": 0,
            "purchaseQuantity": 10, "purchaseRate": 500,
            "status": "draft", "paymentSource": "admin_paid",
            "createdAt": now, "updatedAt": now,
        }

    t1 = post("/api/trips", draft("8801"))
    t2 = post("/api/trips", draft("8802"))
    # 4) Trip-linked bhatta for T2 (Pandu, 620) — precedence test
    bh_t2 = post("/api/driver_bhattas", {
        "id": uid(), "adminId": ADMIN_ID, "driverId": PANDU, "date": TODAY,
        "amount": 620, "status": "pending", "tripId": t2["id"],
        "tripLabel": "DC 8802 · Lakescap", "paidAt": None,
        "createdAt": now, "updatedAt": now,
    })

    manifest = {
        "today": TODAY,
        "driverB": drv_b["id"],
        "bhatta_pandu_555": bh_pandu["id"],
        "bhatta_driverB_777": bh_b["id"],
        "trip_T1": t1["id"],
        "trip_T2": t2["id"],
        "bhatta_T2_linked_620": bh_t2["id"],
    }
    with open("/tmp/it45_manifest.json", "w") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    sys.exit(main())
