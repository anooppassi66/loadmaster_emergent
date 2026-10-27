# Iteration 102 helper: keep db.otp_codes.code fixed (123456) for a test gmail while the UI registers
import sys
import time
from datetime import datetime, timedelta, timezone

from pymongo import MongoClient


def _env(path, key):
    for line in open(path):
        if line.startswith(key + "="):
            return line.split("=", 1)[1].strip().strip('"')


db = MongoClient(_env("/app/backend/.env", "MONGO_URL"))[_env("/app/backend/.env", "DB_NAME")]
gmail = sys.argv[1].lower()
end = time.time() + int(sys.argv[2] if len(sys.argv) > 2 else 240)
while time.time() < end:
    if db.otp_codes.find_one({"_id": gmail}):
        db.otp_codes.update_one({"_id": gmail}, {"$set": {"code": "123456", "expiresAt": datetime.now(timezone.utc) + timedelta(minutes=5)}})
    time.sleep(0.4)
