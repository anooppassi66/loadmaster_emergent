# Soft-delete TEST_ trips created in this iteration (by id only)
import datetime
from pymongo import MongoClient
env=dict(l.strip().split('=',1) for l in open('/app/backend/.env') if '=' in l and not l.startswith('#'))
db=MongoClient(env['MONGO_URL'].strip('"'))[env['DB_NAME'].strip('"')]
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
for tid in ["TEST-t503-sup1","TEST-t503-own1"]:
    r=db.trips.update_one({"id":tid},{"$set":{"deleted":True,"deletedAt":now,"updatedAt":now}}); print(tid, r.modified_count)
print(db.trips.find_one({"id":"mx0qw5rz-7uvh8kw"},{"_id":0,"status":1,"updatedAt":1,"deleted":1}))
