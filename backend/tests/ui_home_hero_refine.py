# UI regression helper (iteration 499): Home hero refine (navy hero, To Collect, GST|BOS split, Received|You'll Pay row).
# Use via browser_automation: login (set localStorage gsm:device_id=e2e-test-device-1, tap 'Login', fill login-phone/login-pin/login-submit),
# strip `attachments` from /api/sync via page.route, wait for home-net-balance, then evaluate INFO_JS.
# Telugu without touching server data: set localStorage 'lm.lang.<userId>'='te' before login (Task id mvrlsc83-iyunfoj).
# Checks: home-net-balance == home-gst-outstanding + home-bos-outstanding; no greeting; home-date present;
# taps: home-receivables->customers?tab=all, home-total-debit->tab=gst, home-bos-sales->tab=non_gst,
# home-total-credit->/received-payments, home-payables->customers?party=suppliers (khata-suppliers aria-selected).
# Active customers sub-tab = customers-tab-<k> with backgroundColor rgb(239, 246, 255).
# NOTE: truncation on web shows as an ellipsis with numberOfLines; scrollWidth check does not catch it -> verify by screenshot.

INFO_JS = """() => {
 const ids=['home-business-name','home-date','home-net-balance','home-gst-outstanding','home-bos-outstanding',
            'home-total-credit','home-payables','home-payables-total','home-receivables','home-total-debit','home-bos-sales','home-tenant-switcher'];
 const o={};
 for (const id of ids){const e=document.querySelector(`[data-testid="${id}"]`); if(!e){o[id]=null;continue;}
   const r=e.getBoundingClientRect(); o[id]={t:e.innerText.replace(/\\n/g,' | '),w:Math.round(r.width),h:Math.round(r.height)};}
 o.greeting=/Good (Morning|Afternoon|Evening)|శుభ/.test(document.body.innerText);
 return o;}"""

TAB_JS = """() => ['all','gst','non_gst'].map(k=>{const e=document.querySelector(`[data-testid="customers-tab-${k}"]`);
  return e? k+':'+getComputedStyle(e).backgroundColor : k+':none'}).join(' ')"""

ACCOUNTS = {
    "task": ("6363636363", "2288"),   # has 3 suppliers, payables ₹2,01,480
    "ravi": ("9666505054", "2288"),   # 0 suppliers -> home-payables hidden
    "super_admin": ("9666888937", "1111"),
    "supervisor_rajendar": ("9088888888", "2288"),  # existing supervisor (not in test_credentials.md); read-only login
}
