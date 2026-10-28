# Helper JS for leading-icon checks (used inline in playwright scripts)
JS = r"""
(ids) => ids.map(id => {
  const el = document.querySelector(`[data-testid="${id}"]`);
  if (!el) return {id, found:false};
  // climb to the bordered wrapper
  let wrap = el.tagName==='INPUT'||el.tagName==='TEXTAREA' ? el.parentElement : el;
  const cs = getComputedStyle(wrap);
  const wr = wrap.getBoundingClientRect();
  const kids = Array.from(wrap.children);
  const first = kids[0];
  const fr = first ? first.getBoundingClientRect() : null;
  const iconTxt = first ? first.textContent : '';
  const iconFont = first ? getComputedStyle(first).fontFamily : '';
  const iconSize = first ? getComputedStyle(first).fontSize : '';
  const iconColor = first ? getComputedStyle(first).color : '';
  const inp = wrap.querySelector('input,textarea');
  return {
    id, found:true, tag: el.tagName,
    radius: cs.borderTopLeftRadius, border: cs.borderTopColor,
    wrapH: Math.round(wr.height), wrapW: Math.round(wr.width),
    iconFont: iconFont.slice(0,30), iconSize, iconColor,
    iconCenterOffset: fr ? Math.round((fr.top+fr.height/2)-(wr.top+wr.height/2)) : null,
    iconLeft: fr ? Math.round(fr.left - wr.left) : null,
    nKids: kids.length,
    lastKidFont: kids.length>1 ? getComputedStyle(kids[kids.length-1]).fontFamily.slice(0,20) : '',
    inputScrollOverflow: inp ? (inp.scrollWidth > inp.clientWidth+1) : null,
    inputVal: inp ? (inp.value||'').slice(0,40) : null,
    overflowX: document.documentElement.scrollWidth > window.innerWidth,
  };
})
"""
