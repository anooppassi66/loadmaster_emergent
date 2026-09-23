"""Seed TEST data for per-month salary rate bug verification (iteration 36).

Creates:
- Driver TEST_RateCheck (salaried, day duty, Rs 31,000/mo)
- 3 present days in Aug 2026 (31-day month) + 3 present days in Sep 2026 (30-day month)
- Adds a trusted device id to super admin s1 for email-2FA bypass on fresh test browser

Expected UI math (driver/[id].tsx):
- Sep 2026 rate = 31000/30 = 1033.33 -> EARNED 3 days = Rs 3,100.00
- Aug 2026 rate = 31000/31 = 1000.00 -> earned 3 days = Rs 3,000.00
- 24h duty rate = 31000/15 = 2066.67 -> Rs 6,200.00 for 3 days
"""
import pymongo
from datetime import datetime, timezone

c = pymongo.MongoClient("mongodb://localhost:27017")
db = c["test_database"]
now = datetime.now(timezone.utc).isoformat()

DRIVER_ID = "testratecheck00001"

# --- Driver ---
db.drivers.update_one(
    {"id": DRIVER_ID},
    {"$set": {
        "id": DRIVER_ID,
        "name": "TEST_RateCheck",
        "phone": "",
        "monthlySalary": 31000,
        "dailyRent": 0,
        "driverType": "salaried",
        "dutyType": "day",
        "createdAt": now,
        "updatedAt": now,
    }},
    upsert=True,
)

# --- Attendance: 3 present days in Aug 2026 (31d) and Sep 2026 (30d) ---
dates = ["2026-08-10", "2026-08-11", "2026-08-12",
         "2026-09-10", "2026-09-11", "2026-09-12"]
for d in dates:
    aid = f"TEST_att_{d}"
    db.attendances.update_one(
        {"id": aid},
        {"$set": {
            "id": aid,
            "driverId": DRIVER_ID,
            "date": d,
            "status": "present",
            "note": "TEST_ per-month rate check",
            "createdAt": now,
            "updatedAt": now,
        }},
        upsert=True,
    )

# --- Trusted device for 2FA bypass (fresh Playwright browser) ---
db.users.update_one(
    {"id": "s1"},
    {"$addToSet": {"trustedDevices": "t1st-de44-4111-8111-111111111111"}},
)

print("Seeded driver:", db.drivers.find_one({"id": DRIVER_ID}, {"_id": 0}))
print("Attendance count:", db.attendances.count_documents({"driverId": DRIVER_ID}))
print("s1 trustedDevices:", db.users.find_one({"id": "s1"})["trustedDevices"])
