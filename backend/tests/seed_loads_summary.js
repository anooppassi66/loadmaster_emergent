// Seed TEST_ trips for Ravi's tenant (Loads Summary card testing). Run: mongosh test_database seed_loads_summary.js
const A="3ae13683-0cc5-44f7-bd6e-45fb36e642ac";
const base={adminId:A,createdByUserId:A,materialId:"mtwjs5lg-bfzvv52",materialName:"M.Sand",vehicleId:"mtvgkkim-vy4nk20",vehicleNumber:"TS31TA0524",driverId:"mtvggs9t-7s8kjd1",driverName:"Ravi",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),test_seed:"TEST_LOADS"};
const mk=(id,date,dc,cust,custName,status,bill,q,r,pq,pr)=>Object.assign({},base,{id,date,dcNo:dc,customerId:cust,customerName:custName,status,billType:bill,quantity:q,rate:r,amount:q*r,purchaseQuantity:pq,purchaseRate:pr});
const G="mtzjodkz-l0dpx61", T="mtve2cgo-xs6cye1";
db.trips.insertMany([
 mk("TEST_LS_D1","2026-10-10T18:30:00.000Z","T901",G,"Goru","draft",null,0,0,10,500),
 mk("TEST_LS_D2","2026-10-15T18:30:00.000Z","T902",T,"Tavi","draft",null,0,0,20,450),
 mk("TEST_LS_N1","2026-10-12T18:30:00.000Z","T903",G,"Goru","published","non_gst",15,800,15,600),
 mk("TEST_LS_G1","2026-10-14T18:30:00.000Z","T904",G,"Goru","published","gst",12.5,1000,12.5,700),
 mk("TEST_LS_G2","2026-10-18T18:30:00.000Z","T905",T,"Tavi","published","gst",8,900,8,650),
 mk("TEST_LS_D3","2026-09-12T18:30:00.000Z","T906",G,"Goru","draft",null,0,0,5,400),
 mk("TEST_LS_N2","2026-09-14T18:30:00.000Z","T907",T,"Tavi","published","non_gst",30,700,30,500),
 mk("TEST_LS_G3","2026-09-16T18:30:00.000Z","T908",G,"Goru","published","gst",9,1100,9,800),
]);
print(db.trips.countDocuments({test_seed:"TEST_LOADS"}));
