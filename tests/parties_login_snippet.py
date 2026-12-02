# Shared login snippet for Parties-page playwright runs (copy into browser_automation scripts)
BASE = "https://customer-trips.preview.emergentagent.com"
LOGIN_JS = "() => { localStorage.clear(); localStorage.setItem('gsm:device_id','e2e-test-device-1'); localStorage.setItem('lm.lang.mvrlsc83-iyunfoj','en'); }"
ROWS_JS = """() => Array.from(document.querySelectorAll('[data-testid^="customer-row-"],[data-testid^="supplier-row-"]'))
  .filter(e => !/-(balance|gst-tag|last-seen|gst-pending)$/.test(e.dataset.testid))
  .map(r => r.innerText.split('\\n')[1])"""
