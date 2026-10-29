// Measures All Trips card layout (customer/amount overlap, truncation, touch targets)
() => {
  const rows = Array.from(document.querySelectorAll('[data-testid^="trip-row-"]')).filter(e => !/sheet$/.test(e.dataset.testid));
  return rows.map(r => {
    const id = r.dataset.testid.replace('trip-row-', '');
    const kids = r.querySelectorAll('div[dir], div');
    // first row = customer + amount
    const texts = Array.from(r.querySelectorAll('div')).filter(d => d.children.length === 0 && d.innerText && d.innerText.trim());
    const cust = texts[0], amt = texts.find(t => /^₹/.test(t.innerText.trim()));
    const cr = cust && cust.getBoundingClientRect(), ar = amt && amt.getBoundingClientRect();
    const mat = Array.from(r.querySelectorAll('div')).find(d => /×\s+₹/.test(d.innerText) && d.querySelectorAll('div').length <= 3 && d.innerText.split('\n').length === 1);
    const docs = Array.from(r.querySelectorAll('[data-testid^="trip-weigh-slip-"],[data-testid^="trip-royalty-"],[data-testid^="trip-pod-"],[data-testid^="trip-miss-slip-"]')).map(d => { const b = d.getBoundingClientRect(); return d.dataset.testid.split('-').slice(0, -1).join('-') + ` ${Math.round(b.width)}x${Math.round(b.height)}`; });
    return {
      id,
      cust: cust && cust.innerText, custRight: cr && Math.round(cr.right), custLines: cr && Math.round(cr.height),
      amt: amt && amt.innerText, amtLeft: ar && Math.round(ar.left), amtRight: ar && Math.round(ar.right), cardRight: Math.round(r.getBoundingClientRect().right),
      amtTruncated: amt ? amt.scrollWidth > amt.clientWidth + 1 : null,
      mat: mat && mat.innerText, matTruncated: mat ? mat.scrollWidth > mat.clientWidth + 1 : null,
      docs,
    };
  });
}
