# Iteration 347: count Ionicons glyphs inside DateTextInput boxes (duplicate calendar icon check)
# Ionicons codepoints: calendar-outline=61910, calendar=61903, time-outline=62942, lock-closed-outline (locked)
JS = r"""
(ids) => ids.map(id => {
  const inp = document.querySelector(`[data-testid="${id}"]`);
  if (!inp) return {id, found:false};
  const cal = document.querySelector(`[data-testid="${id}-cal"]`);
  let box = inp.parentElement;
  while (box && cal && !box.contains(cal)) box = box.parentElement;
  if (!box) return {id, found:true, box:false};
  const br = box.getBoundingClientRect();
  const glyphs = [];
  box.querySelectorAll('*').forEach(e => {
    if (e.children.length) return;
    const ff = getComputedStyle(e).fontFamily || '';
    if (!/ionicons/i.test(ff)) return;
    const t = e.textContent || '';
    if (!t.length) return;
    const r = e.getBoundingClientRect();
    glyphs.push({cp: t.codePointAt(0), left: Math.round(r.left-br.left), cy: Math.round((r.top+r.height/2)-(br.top+br.height/2)), w: Math.round(r.width)});
  });
  const ir = inp.getBoundingClientRect();
  const cr = cal ? cal.getBoundingClientRect() : null;
  return {id, found:true, boxW: Math.round(br.width), boxH: Math.round(br.height),
    glyphs, inputCy: Math.round((ir.top+ir.height/2)-(br.top+br.height/2)), inputLeft: Math.round(ir.left-br.left),
    val: inp.value, ph: inp.placeholder,
    calW: cr ? Math.round(cr.width) : null, calH: cr ? Math.round(cr.height) : null,
    overflowX: document.documentElement.scrollWidth > window.innerWidth};
})
"""
