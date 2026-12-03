import type { SupplierLedgerRow } from "./store";

const money = (n: number) =>
  `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const dmy = (ymd: string) => {
  const [y, m, d] = ymd.slice(0, 10).split("-");
  return d ? `${d}-${m}-${y}` : ymd;
};

/** Supplier statement (payables): Opening + Purchases − Payments = Balance. */
export function buildSupplierStatement(input: {
  business: string;
  supplier: { name: string; phone?: string; gstin?: string; address?: string };
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  opening: number;
  rows: SupplierLedgerRow[]; // ascending, already filtered to the range
}) {
  const { business, supplier, from, to, opening, rows } = input;
  let bal = opening;
  let purchases = 0;
  let paid = 0;
  const body = rows
    .map((r) => {
      bal += r.amount;
      if (r.amount > 0) purchases += r.amount;
      else paid -= r.amount;
      const lines = [r.sub, r.qtyLabel && `Qty: ${r.qtyLabel}`].filter(Boolean) as string[];
      return `<tr><td class="d">${dmy(r.date)}</td><td><div class="t">${esc(r.title)}</div>${lines.map((l) => `<div class="sub">${esc(l)}</div>`).join("")}</td>
        <td class="n pd">${r.amount < 0 ? money(r.amount) : ""}</td><td class="n">${r.amount > 0 ? money(r.amount) : ""}</td>
        <td class="n b">${money(bal)}${bal < 0 ? " Adv" : ""}</td></tr>`;
    })
    .join("");
  const now = new Date();
  const generated = `${String(now.getDate()).padStart(2, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${now.getFullYear()}`;
  const balLabel = bal >= 0 ? "Balance to Pay" : "Advance";
  const meta = [supplier.phone && `Mobile: ${supplier.phone}`, supplier.gstin && `GSTIN: ${supplier.gstin}`, supplier.address]
    .filter(Boolean)
    .map((x) => esc(String(x)))
    .join(" &nbsp;·&nbsp; ");
  const html = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
@page{size:A4;margin:16mm 14mm}
*{box-sizing:border-box}
@media screen{body{padding:20px}}
body{font-family:-apple-system,Roboto,"Segoe UI",Arial,sans-serif;color:#0f172a;margin:0;font-size:11px;line-height:1.4;font-variant-numeric:tabular-nums}
.brand-strip{height:6px;background:#1A365D;border-bottom:2px solid #FDB913;border-radius:2px;margin-bottom:14px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:10px;border-bottom:2px solid #0f172a}
.brand{font-size:18px;font-weight:800;letter-spacing:.3px;margin:0}
.kicker{font-size:9px;font-weight:700;letter-spacing:1.4px;color:#64748b;text-transform:uppercase;margin-top:2px}
.period{text-align:right;font-size:10px;color:#475569}.period b{display:block;color:#0f172a;font-size:11px;white-space:nowrap}
.party{display:flex;justify-content:space-between;align-items:flex-start;margin-top:14px}
.party .name{font-size:14px;font-weight:700;margin-top:2px}.muted{color:#64748b;font-size:10px}
.due{text-align:right}.due b{display:block;font-size:16px;color:#b45309;white-space:nowrap}
.sum{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px}
.sum div{border:1px solid #e2e8f0;border-radius:6px;padding:8px 10px;min-width:0}
.sum span{display:block;font-size:9px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:.5px;white-space:nowrap}
.sum b{display:block;font-size:13px;margin-top:3px;white-space:nowrap;text-align:right}
.sum .acc{border-color:#f59e0b;background:#fffbeb}.sum .acc b{color:#b45309}
table{width:100%;border-collapse:collapse;margin-top:16px;table-layout:fixed}
thead{display:table-header-group}tfoot{display:table-row-group}
th{background:#f1f5f9;color:#334155;font-size:9px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;padding:7px 8px;text-align:left;border-top:1px solid #cbd5e1;border-bottom:1px solid #cbd5e1}
td{padding:7px 8px;border-bottom:1px solid #e2e8f0;vertical-align:top}
tr{page-break-inside:avoid;break-inside:avoid}
.d{white-space:nowrap;color:#334155}.t{font-weight:600}.sub{color:#64748b;font-size:9.5px;margin-top:1px;word-break:break-word}
.n{text-align:right;white-space:nowrap}.pd{color:#15803d}.b{font-weight:700}
.tot td{border-top:1.5px solid #0f172a;border-bottom:1.5px solid #0f172a;font-weight:800;background:#f8fafc}
.foot{margin-top:18px;padding-top:8px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;color:#94a3b8;font-size:9px}
</style></head><body>
<div class="brand-strip"></div>
<div class="top"><div><h1 class="brand">${esc(business || "Supplier Statement")}</h1><div class="kicker">Supplier Statement</div></div>
<div class="period">Statement Period<b>${dmy(from)} – ${dmy(to)}</b></div></div>
<div class="party"><div><div class="kicker">Statement For</div><div class="name">${esc(supplier.name)}</div>${meta ? `<div class="muted">${meta}</div>` : ""}</div>
<div class="due"><div class="kicker">${balLabel}</div><b>${money(bal)}</b></div></div>
<div class="sum"><div><span>Opening</span><b>${money(opening)}</b></div><div><span>Purchases</span><b>${money(purchases)}</b></div><div><span>Paid</span><b>${money(paid)}</b></div><div class="acc"><span>${balLabel}</span><b>${money(bal)}</b></div></div>
<table><colgroup><col style="width:13%"/><col style="width:39%"/><col style="width:16%"/><col style="width:16%"/><col style="width:16%"/></colgroup>
<thead><tr><th>Date</th><th>Description</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr></thead>
<tbody><tr><td class="d">${dmy(from)}</td><td><div class="t">Opening Balance</div></td><td></td><td></td><td class="n b">${money(opening)}</td></tr>${body}
<tr class="tot"><td></td><td>Total</td><td class="n">${money(paid)}</td><td class="n">${money(purchases)}</td><td class="n">${money(bal)}${bal < 0 ? " Adv" : ""}</td></tr></tbody></table>
<div class="foot"><span>Generated on ${generated}</span><span>LoadMaster</span></div>
</body></html>`;
  const summary = `${business ? business + "\n" : ""}Statement for ${supplier.name} (${dmy(from)} to ${dmy(to)})\nPurchases: ${money(purchases)}\nPaid: ${money(paid)}\n${bal >= 0 ? "Balance to pay" : "Advance"}: ${money(bal)}`;
  return { html, summary };
}
