# Overlay layering helpers (iteration_67) — paste into browser_automation scripts.
# Passive toasts are pointer-events:none, so document.elementFromPoint skips them.
# TOP_JS temporarily forces pointer-events:auto on the element + descendants, then
# checks whether elementFromPoint at its centre resolves inside it (= topmost).
TOP_JS = """(tid) => { const els=[...document.querySelectorAll('[data-testid="'+tid+'"]')];
 if(!els.length) return 'NOTFOUND'; const out=[];
 for(const el of els){const r=el.getBoundingClientRect(); const all=[el,...el.querySelectorAll('*')];
  all.forEach(n=>n.style.setProperty('pointer-events','auto','important'));
  const t=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2);
  all.forEach(n=>n.style.removeProperty('pointer-events'));
  out.push(JSON.stringify({top: !!t && el.contains(t), txt: el.innerText.replace(/\\n/g,' ').slice(0,70)}));}
 return out.join(' | ');}"""

LEFTOVER_JS = """() => !!document.elementFromPoint(195,450).closest('[aria-modal]')"""

# Verified flows (Admin Ravi 9666505054 / 2288, viewport 390x844):
#  /driver/mv4yn6ii-042nagj -> driver-sec-bhatta -> driver-bhatta-save (empty note) -> toast-error top
#  bhatta-del-<id> -> bhatta-confirm-delete -> popup-cancel / bhatta-confirm-delete-btn
#  /trip-overview -> trip-end-<id> -> end-trip-submit -> toast-error top
#  /bills -> bill-row-<id> -> sheet-delete -> app-popup top (seed localStorage 'gsm:bills')
#  /trips -> trips-tab-non_gst -> trip-row-<id> -> trip-delete -> trip-confirm-delete -> toast-action (Undo)
