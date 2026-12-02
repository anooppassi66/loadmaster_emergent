# List trips of an admin by phone
import sys
from pymongo import MongoClient
env=dict(l.strip().split('=',1) for l in open('/app/backend/.env') if '=' in l and not l.startswith('#'))
db=MongoClient(env['MONGO_URL'].strip('"'))[env['DB_NAME'].strip('"')]
u=db.users.find_one({"phone":sys.argv[1]},{"_id":0,"id":1})
for t in db.trips.find({"adminId":u["id"]},{"_id":0,"id":1,"status":1,"date":1,"dcNo":1,"loadingPointId":1,"deleted":1,"deletedAt":1}).sort("date",-1).limit(int(sys.argv[2]) if len(sys.argv)>2 else 12):
    print(t)
