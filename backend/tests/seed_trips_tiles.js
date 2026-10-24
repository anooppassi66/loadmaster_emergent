// Seed TEST_ trips for Ravi's tenant (All Trips month bar + tiles testing). Run: mongosh test_database seed_trips_tiles.js
// Cleanup: db.trips.deleteMany({test_seed:'TEST_TILES'})
const A="3ae13683-0cc5-44f7-bd6e-45fb36e642ac";
db.trips.deleteMany({test_seed:"TEST_TILES"});
const base={adminId:A,createdByUserId:A,materialId:"mtwjs5lg-bfzvv52",materialName:"M.Sand",vehicleId:"mtvgkkim-vy4nk20",vehicleNumber:"TS31TA0524",driverId:"mtvggs9t-7s8kjd1",driverName:"Ravi",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),test_seed:"TEST_TILES"};
const mk=(id,date,dc,cust,custName,status,bill,q,r,pq,pr)=>Object.assign({},base,{id,date,dcNo:dc,customerId:cust,customerName:custName,status,billType:bill,quantity:q,rate:r,amount:q*r,purchaseQuantity:pq,purchaseRate:pr});
const TW="mvlxy911-bn785vg", AV="mvmao24v-fo9x7gt";
db.trips.insertMany([
 mk("TEST_TL_N1","2026-10-04T18:30:00.000Z","T801",TW,"Twins","published","non_gst",10,1000,10,700),
 mk("TEST_TL_N2","2026-10-07T18:30:00.000Z","T802",AV,"Avanthika","published","non_gst",5,800,5,600),
 mk("TEST_TL_G1","2026-10-11T18:30:00.000Z","T803",TW,"Twins","published","gst",12,1000,12,700),
 mk("TEST_TL_G2","2026-10-13T18:30:00.000Z","T804",AV,"Avanthika","published","gst",8,900,8,650),
 mk("TEST_TL_D1","2026-10-14T18:30:00.000Z","T805",TW,"Twins","draft",null,0,0,10,500),
 mk("TEST_TL_N3","2026-09-13T18:30:00.000Z","T806",TW,"Twins","published","non_gst",30,700,30,500),
 mk("TEST_TL_G3","2026-09-15T18:30:00.000Z","T807",AV,"Avanthika","published","gst",9,1100,9,800),
 mk("TEST_TL_D2","2026-09-11T18:30:00.000Z","T808",AV,"Avanthika","draft",null,0,0,5,400),
]);
print(db.trips.countDocuments({test_seed:"TEST_TILES"}));
