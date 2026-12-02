# Seed one TEST_ supplier trip (status new) for Rohiy, copying an existing trip's shape
import sys, datetime
from pymongo import MongoClient
env=dict(l.strip().split('=',1) for l in open('/app/backend/.env') if '=' in l and not l.startswith('#'))
db=MongoClient(env['MONGO_URL'].strip('"'))[env['DB_NAME'].strip('"')]
tid=sys.argv[1]
t=db.trips.find_one({"id":"mx5rsoui-dm89gcb"},{"_id":0})
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
t.update(id=tid, siteLandmark="TEST_Site503", status="new", dcNo=None, createdAt=now, updatedAt=now,
         date=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT12:00:00.000Z'), paymentSource="admin_paid")
db.trips.insert_one(t); print("seeded", tid)
