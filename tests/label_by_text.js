(names) => {
  // Measure style of the visible text node whose innerText exactly matches each name (case-insensitive)
  const out = {};
  const all = Array.from(document.querySelectorAll('div[dir="auto"]'));
  for (const n of names) {
    const t = all.find(x => (x.innerText || '').trim().toLowerCase() === n.toLowerCase() && x.getBoundingClientRect().height > 0);
    if (!t) { out[n] = 'NOT FOUND'; continue; }
    const c = getComputedStyle(t);
    out[n] = { text: t.innerText.trim(), fs: c.fontSize, fam: c.fontFamily.split(',')[0], color: c.color, tt: c.textTransform, mb: c.marginBottom };
  }
  return out;
}
