// Shareable single-transaction documents for the Customer ledger (Dec 2026):
//  • Payment Receipt  — tap a "Received" row → View Receipt
//  • Delivery Challan — tap a trip row → View Delivery Challan
// View/share only — nothing here touches ledger data. Same visual language
// as the Invoice PDF (no top strip, navy accents, A4).
import { numberToWordsIndian } from "./pdf";

type Biz = { name: string; address?: string; phone?: string; email?: string; gstin?: string; logo?: string };

const esc = (s: string | number | null | undefined) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const inr = (n: number) =>
  "₹" + (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function shell(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=820, initial-scale=1"/>
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; }
  body { margin: 0; color: #333; background: #fff; font-size: 13px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 15mm 14mm; }
  .page { max-width: 760px; margin: 0 auto; padding: 24px; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .biz { display: flex; gap: 10px; align-items: flex-start; }
  .biz img { width: 56px; height: 56px; object-fit: contain; }
  .biz h1 { margin: 0 0 4px; font-size: 18px; color: #111; }
  .biz div { font-size: 12px; line-height: 1.5; }
  .doc { text-align: right; }
  .doc h2 { margin: 0; font-size: 24px; font-weight: 400; color: #2F80B9; letter-spacing: .5px; }
  .doc .no { font-weight: 700; margin-top: 4px; }
  .meta { display: flex; justify-content: space-between; margin-top: 28px; gap: 16px; }
  .lbl { font-size: 11.5px; color: #777; }
  .val { font-size: 13.5px; font-weight: 700; color: #111; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 22px; }
  th { background: #2F80B9; color: #fff; font-size: 12px; text-align: left; padding: 9px 10px; }
  td { padding: 10px; border-bottom: 1px solid #e5e7eb; font-size: 13px; vertical-align: top; }
  .num { text-align: right; }
  .amt { margin-top: 22px; padding: 16px; background: #EEF5FB; border-radius: 6px; display: flex; justify-content: space-between; align-items: center; }
  .amt .big { font-size: 22px; font-weight: 800; color: #111; }
  .words { margin-top: 10px; font-size: 12px; font-style: italic; }
  .sign { display: flex; justify-content: space-between; margin-top: 70px; font-size: 12px; color: #555; }
  .sign div { border-top: 1px solid #999; padding-top: 6px; min-width: 200px; text-align: center; }
  .foot { margin-top: 28px; font-size: 11px; color: #888; text-align: center; }
</style></head><body><div class="page">${body}</div></body></html>`;
}

function bizBlock(b: Biz): string {
  return `<div class="biz">${b.logo ? `<img src="${esc(b.logo)}" alt=""/>` : ""}<div>
    <h1>${esc(b.name)}</h1>
    ${b.address ? `<div>${esc(b.address)}</div>` : ""}
    ${b.phone ? `<div>${esc(b.phone)}</div>` : ""}
    ${b.email ? `<div>${esc(b.email)}</div>` : ""}
    ${b.gstin ? `<div>GSTIN: ${esc(b.gstin)}</div>` : ""}
  </div></div>`;
}

export function buildReceiptHTML(i: {
  business: Biz;
  customerName: string;
  customerPhone?: string;
  receiptNo?: string | null;
  date: string; // display date
  amount: number;
  method?: string; // "PhonePe · Account transfer"
  balanceAfter?: number | null;
}): string {
  const title = `Payment Receipt ${i.receiptNo || ""}`.trim();
  const words = numberToWordsIndian(Number(i.amount) || 0);
  const rno = (i.receiptNo || "").replace(/^#\s*/, "");
  return shell(
    title,
    `<div class="top">${bizBlock(i.business)}
      <div class="doc"><h2>PAYMENT RECEIPT</h2>${rno ? `<div class="no"># ${esc(rno)}</div>` : ""}</div></div>
    <div class="meta">
      <div><div class="lbl">Received From</div><div class="val">${esc(i.customerName)}</div>${i.customerPhone ? `<div>${esc(i.customerPhone)}</div>` : ""}</div>
      <div style="text-align:right"><div class="lbl">Receipt Date</div><div class="val">${esc(i.date)}</div>
        ${i.method ? `<div class="lbl" style="margin-top:10px">Payment Mode</div><div class="val">${esc(i.method)}</div>` : ""}</div>
    </div>
    <div class="amt"><span>Amount Received</span><span class="big">${inr(i.amount)}</span></div>
    <div class="words">${esc(words)}</div>
    ${i.balanceAfter != null ? `<table><tr><td>Balance Due after this payment</td><td class="num"><b>${inr(Math.max(0, i.balanceAfter))}${i.balanceAfter < 0 ? ` (Advance ${inr(-i.balanceAfter)})` : ""}</b></td></tr></table>` : ""}
    <div class="sign"><span></span><div>Authorised Signatory<br/>${esc(i.business.name)}</div></div>
    <div class="foot">Thank you for your payment.</div>`,
  );
}

export function buildChallanHTML(i: {
  business: Biz;
  customerName: string;
  customerPhone?: string;
  dcNo?: string | null;
  date: string;
  time?: string;
  site?: string | null;
  vehicleNo?: string | null;
  driverName?: string | null;
  material: string;
  qty: number;
  rate?: number;
  /** Trip's saved amount (falls back to qty × rate). */
  amount?: number;
  showRates: boolean;
}): string {
  const amount = i.amount != null && !isNaN(Number(i.amount))
    ? Number(i.amount)
    : +((Number(i.qty) || 0) * (Number(i.rate) || 0)).toFixed(2);
  const title = `Delivery Challan ${i.dcNo ? `DC ${i.dcNo}` : ""}`.trim();
  return shell(
    title,
    `<div class="top">${bizBlock(i.business)}
      <div class="doc"><h2>DELIVERY CHALLAN</h2>${i.dcNo ? `<div class="no">DC ${esc(i.dcNo)}</div>` : ""}</div></div>
    <div class="meta">
      <div><div class="lbl">Deliver To</div><div class="val">${esc(i.customerName)}</div>${i.customerPhone ? `<div>${esc(i.customerPhone)}</div>` : ""}
        ${i.site ? `<div class="lbl" style="margin-top:10px">Site</div><div class="val">${esc(i.site)}</div>` : ""}</div>
      <div style="text-align:right"><div class="lbl">Date</div><div class="val">${esc(i.date)}${i.time ? ` · ${esc(i.time)}` : ""}</div>
        ${i.vehicleNo ? `<div class="lbl" style="margin-top:10px">Vehicle No</div><div class="val">${esc(i.vehicleNo)}</div>` : ""}
        ${i.driverName ? `<div class="lbl" style="margin-top:10px">Driver</div><div class="val">${esc(i.driverName)}</div>` : ""}</div>
    </div>
    <table><thead><tr><th>Material</th><th class="num">Qty</th>${i.showRates ? `<th class="num">Rate</th><th class="num">Amount</th>` : ""}</tr></thead>
      <tbody><tr><td>${esc(i.material)}</td><td class="num">${esc(i.qty)}</td>${i.showRates ? `<td class="num">${inr(i.rate || 0)}</td><td class="num"><b>${inr(amount)}</b></td>` : ""}</tr></tbody></table>
    <div class="sign"><div>Received by (Name &amp; Signature)</div><div>For ${esc(i.business.name)}</div></div>
    <div class="foot">Goods received in good condition.</div>`,
  );
}
