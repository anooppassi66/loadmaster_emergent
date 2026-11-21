# Shared login helper for label/multiline retests (exec into dict G)
URL = "https://customer-trips.preview.emergentagent.com"

async def login(page, phone="9666505054", pin="2288"):
    await page.set_viewport_size({"width": 390, "height": 844})
    await page.goto(URL + "/login")
    await page.evaluate("localStorage.setItem('gsm:device_id','e2e-test-device-1')")
    await page.goto(URL + "/login")
    await page.wait_for_selector('[data-testid="login-phone"]', timeout=30000)
    await page.fill('[data-testid="login-phone"]', phone)
    await page.fill('[data-testid="login-pin"]', pin)
    await page.click('[data-testid="login-submit"]', force=True)
    await page.wait_for_timeout(4000)
    print("logged in, url:", page.url)

async def goto(page, path, sel):
    await page.goto(URL + path)
    await page.wait_for_selector(sel, timeout=20000)
    await page.wait_for_timeout(1200)

LABEL_JS = open('/app/tests/label_helpers2.js').read()
