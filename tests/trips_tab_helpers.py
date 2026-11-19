# Helper JS snippets for Trips tab redesign UI tests (used inline in browser_automation scripts)
COLLECT_JS = """async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const seen = {};
  const grab = () => document.querySelectorAll('[data-testid^="trip-row-"]').forEach(e => {
    const m = e.innerText.match(/₹\\s?([\\d,]+\\.\\d{2})/);
    seen[e.getAttribute('data-testid')] = m ? parseFloat(m[1].replace(/,/g, '')) : 0;
  });
  const sc = [...document.querySelectorAll('div')].filter(d => { const s = getComputedStyle(d); return (s.overflowY === 'auto' || s.overflowY === 'scroll') && d.scrollHeight > d.clientHeight; });
  const el = sc.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
  grab();
  if (el) { for (let i = 0; i < 40; i++) { el.scrollTop += 500; await sleep(150); grab(); if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) break; } el.scrollTop = 0; }
  const vals = Object.values(seen);
  return { n: vals.length, sum: Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100 };
}"""
