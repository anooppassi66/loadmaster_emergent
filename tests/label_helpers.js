() => {
  // Field label audit: for every input/textarea and testID'd pressable field,
  // find the bordered wrapper, then the label text immediately above it.
  const out = [];
  const seen = new Set();
  const nodes = Array.from(document.querySelectorAll('input, textarea, [data-testid]'));
  for (const el of nodes) {
    const r0 = el.getBoundingClientRect();
    if (r0.width === 0 || r0.height < 30 || r0.height > 300) continue;
    if (!['INPUT','TEXTAREA'].includes(el.tagName)) { const c0=getComputedStyle(el); if (!(parseFloat(c0.borderTopWidth)>=1 && parseFloat(c0.borderTopLeftRadius)>0)) continue; }
    let w = el;
    for (let i = 0; i < 6 && w; i++) {
      const cs = getComputedStyle(w);
      if (parseFloat(cs.borderTopWidth) >= 1 && parseFloat(cs.borderTopLeftRadius) > 0) break;
      w = w.parentElement;
    }
    if (!w) continue;
    const prev = w.previousElementSibling;
    if (!prev) continue;
    const txt = (prev.innerText || '').trim();
    if (!txt || seen.has(prev)) continue;
    seen.add(prev);
    const cs = getComputedStyle(prev);
    out.push({
      label: txt.slice(0, 40).replace(/\n/g, ' | '),
      tid: el.getAttribute('data-testid'),
      fs: cs.fontSize, fam: cs.fontFamily.split(',')[0], fw: cs.fontWeight, color: cs.color, tt: cs.textTransform, ls: cs.letterSpacing,
      mb: cs.marginBottom,
      boxH: Math.round(w.getBoundingClientRect().height),
    });
  }
  return out;
}
