() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < window.innerHeight * 6; };
  const leaves = Array.from(document.querySelectorAll('div[dir=auto], span[dir=auto]')).filter(el => el.children.length === 0 && vis(el));
  const english = new Set(); const clipped = []; const ph = [];
  for (const el of leaves) {
    const t = (el.textContent || '').trim();
    if (!t) continue;
    if (/[\u0C00-\u0C7F]/.test(t)) {
      if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2) clipped.push(t.slice(0, 40) + ` [${el.scrollWidth}/${el.clientWidth}w ${el.scrollHeight}/${el.clientHeight}h]`);
      continue;
    }
    if (/[A-Za-z]{3,}/.test(t) && t.length < 80) english.add(t);
  }
  document.querySelectorAll('input, textarea').forEach(i => { if (vis(i) && i.placeholder) ph.push(i.placeholder); });
  return { english: Array.from(english), clipped, placeholders: ph };
}
