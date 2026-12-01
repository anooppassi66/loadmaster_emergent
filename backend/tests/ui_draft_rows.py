# Reusable Playwright snippet body (iteration 491) — Customer Details draft rows in ledger.
# Used via browser_automation tool; kept here for reference.
DUMP_JS = """() => Array.from(document.querySelectorAll('[data-testid^="ledger-row-"], [data-testid^="ledger-draft-"]')).map(e => e.getAttribute('data-testid') + ' | ' + e.innerText.replace(/\\n/g,' / '))"""
# Inject Ravi quotes (web localStorage does not receive them on full sync):
INJECT_JS = """async () => {
  const t = localStorage.getItem('gsm_session_token');
  const res = await fetch('/api/sync', {headers: {Authorization: 'Bearer ' + t}});
  const j = await res.json();
  const slim = (j.quotes||[]).map(q => { const c = {...q}; delete c.attachments; for (const k of Object.keys(c)) if (typeof c[k]==='string' && c[k].length>3000) delete c[k]; return c; });
  localStorage.setItem('gsm:quotes', JSON.stringify(slim));
  return slim.length;
}"""
