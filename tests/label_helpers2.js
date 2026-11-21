() => {
  // Label-ish text audit: a text node whose next sibling is a field/chip group/photo box.
  const out = [];
  const texts = Array.from(document.querySelectorAll('div[dir="auto"]'));
  for (const t of texts) {
    const r = t.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (t.parentElement && t.parentElement.closest('div[dir="auto"]')) continue;
    let anchor = t;
    let nxt = t.nextElementSibling;
    if (!nxt && t.parentElement && t.parentElement.children.length <= 3) { anchor = t.parentElement; nxt = anchor.nextElementSibling; }
    if (!nxt) continue;
    const nr = nxt.getBoundingClientRect();
    if (nr.height < 30) continue;
    const hasField = nxt.matches('input,textarea,[data-testid]') || nxt.querySelector('input,textarea,[data-testid]');
    if (!hasField) continue;
    const cs = getComputedStyle(t);
    const fs = parseFloat(cs.fontSize);
    if (fs > 15) continue;
    const txt = (t.innerText || '').trim().replace(/\n/g, ' | ');
    if (!txt || txt.length > 45) continue;
    const tid = nxt.getAttribute('data-testid') || (nxt.querySelector('[data-testid]') || {}).getAttribute?.('data-testid');
    out.push({ label: txt, fs: cs.fontSize, fam: cs.fontFamily.split(',')[0], color: cs.color, tt: cs.textTransform, tid });
  }
  return out;
}
