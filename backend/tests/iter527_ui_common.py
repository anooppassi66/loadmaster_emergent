# Iter 527 shared Playwright preamble (paste-in reference): localhost + API proxy + Task admin login.
HOST = "https://customer-trips.preview.emergentagent.com"
# async def proxy(route): url = route.request.url.replace(HOST + "/api", "http://localhost:8001/api"); resp = await route.fetch(url=url); await route.fulfill(response=resp)
# await page.route(HOST + "/api/**", proxy)
# Login: set localStorage gsm:device_id=e2e-test-device-1, fill login-phone 6363636363 / login-pin 2288 (auto-submit)
# Add Trip pickers: add-trip-customer/material/vehicle/driver/site -> picker-option-<id>; site option picker-option-Miyapur
