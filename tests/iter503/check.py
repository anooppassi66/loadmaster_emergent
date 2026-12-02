# Print key fields of a trip from Mongo
import sys
from pymongo import MongoClient
env=dict(l.strip().split('=',1) for l in open('/app/backend/.env') if '=' in l and not l.startswith('#'))
db=MongoClient(env['MONGO_URL'].strip('"'))[env['DB_NAME'].strip('"')]
for tid in sys.argv[1:]:
    t=db.trips.find_one({"id":tid},{"_id":0})
    print({k:t.get(k) for k in ["id","status","vehicleNumber","vehicleId","purchaseQuantity","purchaseRate","deleted","deletedAt","updatedAt"]} if t else (tid,"NOT FOUND"))
