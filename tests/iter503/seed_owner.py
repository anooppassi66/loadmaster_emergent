# Seed one TEST_ owner draft trip for Task (copy of an existing trip shape, no loading point, no purchase)
import sys, datetime
from pymongo import MongoClient
env=dict(l.strip().split('=',1) for l in open('/app/backend/.env') if '=' in l and not l.startswith('#'))
db=MongoClient(env['MONGO_URL'].strip('"'))[env['DB_NAME'].strip('"')]
u=db.users.find_one({"phone":"6363636363"},{"_id":0,"id":1,"businessType":1})
print(u)
t=db.trips.find_one({"adminId":u["id"],"status":"draft","deleted":{"$ne":True},"driverId":{"$ne":None}},{"_id":0}) or db.trips.find_one({"adminId":u["id"],"status":"published","deleted":{"$ne":True},"driverId":{"$ne":None}},{"_id":0})
print("template", t["id"], t["status"], t.get("loadingPointId"))
now=datetime.datetime.now(datetime.timezone.utc)
t.update(id=sys.argv[1], siteLandmark="TEST_OwnerSite503", status="draft", dcNo=None, createdAt=now.isoformat(), updatedAt=now.isoformat(),
         date=now.strftime('%Y-%m-%dT12:00:00.000Z'), loadingPointId=None, loadingPointName=None, loadingLat=None, loadingLng=None,
         purchaseQuantity=12, purchaseRate=400, quantity=0, rate=0, amount=0, invoicedInInvoiceId=None, invoicedAt=None,
         purchasePaidAmount=None, purchasePaidAt=None, purchasePaidVia=None, approvedAt=None, completedAt=None)
db.trips.insert_one(t); print("seeded", sys.argv[1])
