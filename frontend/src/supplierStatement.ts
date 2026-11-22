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
      return `<tr><td>${dmy(r.date)}</td><td>${esc(r.title)}${r.sub ? `<div class="sub">${esc(r.sub)}</div>` : ""}</td>
        <td class="n">${r.amount > 0 ? money(r.amount) : ""}</td><td class="n">${r.amount < 0 ? money(r.amount) : ""}</td>
        <td class="n">${money(bal)}${bal < 0 ? " Adv" : ""}</td></tr>`;
    })
    .join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
body{font-family:-apple-system,Roboto,Arial,sans-serif;color:#0f172a;margin:24px;font-size:12px}
h1{font-size:18px;margin:0}h2{font-size:14px;margin:16px 0 4px}.muted{color:#64748b}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border-bottom:1px solid #e2e8f0;padding:6px;text-align:left;vertical-align:top}
th{background:#f1f5f9;font-size:11px;text-transform:uppercase}.n{text-align:right;white-space:nowrap}.sub{color:#64748b;font-size:10px}
.sum{display:flex;gap:8px;margin-top:12px}.sum div{flex:1;border:1px solid #e2e8f0;border-radius:8px;padding:8px}.sum b{display:block;font-size:14px;margin-top:2px}
</style></head><body>
<h1>${esc(business || "Supplier Statement")}</h1><div class="muted">Supplier Statement · ${dmy(from)} to ${dmy(to)}</div>
<h2>${esc(supplier.name)}</h2><div class="muted">${[supplier.phone, supplier.gstin && `GSTIN ${supplier.gstin}`, supplier.address].filter(Boolean).map((x) => esc(String(x))).join(" · ")}</div>
<div class="sum"><div>Opening<b>${money(opening)}</b></div><div>Purchases<b>${money(purchases)}</b></div><div>Paid<b>${money(paid)}</b></div><div>${bal >= 0 ? "Balance to Pay" : "Advance"}<b>${money(bal)}</b></div></div>
<table><thead><tr><th>Date</th><th>Particulars</th><th class="n">Purchase</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead>
<tbody><tr><td>${dmy(from)}</td><td>Opening Balance</td><td></td><td></td><td class="n">${money(opening)}</td></tr>${body}</tbody></table>
</body></html>`;
  const summary = `${business ? business + "\n" : ""}Statement for ${supplier.name} (${dmy(from)} to ${dmy(to)})\nPurchases: ${money(purchases)}\nPaid: ${money(paid)}\n${bal >= 0 ? "Balance to pay" : "Advance"}: ${money(bal)}`;
  return { html, summary };
}
