# UI regression (Trips tab summary count == visible rows; invoice-loads note). Paste body into browser_automation.
# Uses window.__exp(month, tab) for independent expected values computed from localStorage.
EXPECTED_JS = r"""
(args) => {
  const [month, tab] = args;
  const trips = JSON.parse(localStorage.getItem('gsm:trips') || '[]');
  const quotes = JSON.parse(localStorage.getItem('gsm:quotes') || '[]');
  const key = (d) => { const x = new Date(d); if (isNaN(x)) return ''; return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}`; };
  const op = trips.filter(t => !t.deleted && !['new','loading','cancelled'].includes(t.status));
  const pub = op.filter(t => t.status !== 'draft' && key(t.date) === month);
  const pick = tab === 'gst' ? pub.filter(t => t.billType === 'gst') : tab === 'non_gst' ? pub.filter(t => t.billType !== 'gst') : pub;
  const linked = new Set(op.map(t => t.invoicedInInvoiceId).filter(Boolean));
  const linkedAll = new Set(trips.map(t => t.invoicedInInvoiceId).filter(Boolean));
  const inv = quotes.filter(q => q.documentType === 'invoice' && q.customerId && q.date && q.date.slice(0,7) === month);
  const direct = inv.filter(q => !linked.has(q.id));
  return {
    count: pick.length, amount: Math.round(pick.reduce((s,t)=>s+(t.amount||0),0)*100)/100,
    invInMonth: inv.length, directCount: direct.length,
    directLoads: direct.reduce((s,q)=>s+(q.items?.length||0),0),
    directAmt: Math.round(direct.reduce((s,q)=>s+(Number(q.total)||0),0)*100)/100,
    directLinkedByNonOpTrip: direct.filter(q => linkedAll.has(q.id)).map(q=>q.number||q.id),
    directStatuses: direct.map(q => `${q.number||q.id}:${q.status||''}:${q.items?.length||0}:${q.total}`),
    quotesTotal: quotes.length, tripsTotal: trips.length,
  };
}
"""
