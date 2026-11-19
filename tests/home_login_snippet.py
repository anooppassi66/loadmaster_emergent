# Shared login snippet for browser_automation (Task admin) - reference only
LOGIN = '''
await page.evaluate("() => { localStorage.setItem('gsm:device_id','e2e-test-device-1'); }")
await page.reload()
await page.wait_for_timeout(4000)
await page.click('[data-testid="ra-open-login"]', force=True)
await page.wait_for_timeout(1000)
await page.fill('[data-testid="login-phone"]', "6363636363")
await page.fill('[data-testid="login-pin"]', "2288")
await page.click('[data-testid="login-submit"]', force=True)
await page.wait_for_selector('[data-testid="home-receivables"]', timeout=20000)
'''
