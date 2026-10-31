# Seed TEST_ customer + invoice for Credit Note UI test (iteration 182)
import requests
B=[l.split("=",1)[1].strip().strip('"') for l in open("/app/frontend/.env") if l.startswith("EXPO_PUBLIC_BACKEND_URL=")][0]
j=requests.post(B+"/api/signin",json={"phone":"6363636363","pin":"2288","deviceId":"e2e-test-device-1"}).json()
H={"Authorization":"Bearer "+j["sessionToken"],"X-User-Id":j["id"]}
A=j["id"]
c={"id":"TEST_cnui2_cust","adminId":A,"name":"TEST_CN UI2 Cust"}
print(requests.post(B+"/api/customers",json=c,headers=H).status_code)
inv={"id":"TEST_cnui2_inv","adminId":A,"number":"INV-901","documentType":"invoice","status":"sent","date":"2026-01-05",
 "customerId":c["id"],"billToName":c["name"],"items":[{"name":"Sand","qty":10,"rate":100,"cgstPct":2.5,"sgstPct":2.5,"hsn":"2505"}],
 "subTotal":1000,"cgstAmount":25,"sgstAmount":25,"total":1050}
print(requests.post(B+"/api/quotes",json=inv,headers=H).status_code)
