import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import type { Customer, Material, Payment, Trip, Vehicle } from "./types";
import { formatCurrency, formatDate } from "./store";

type Row =
  | ({ kind: "trip" } & Trip)
  | ({ kind: "payment" } & Payment);

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildLedgerHTML(input: {
  brandName?: string;
  customer: Customer;
  trips: Trip[];
  payments: Payment[];
  materials: Material[];
  vehicles: Vehicle[];
  drivers?: { id: string; name: string }[];
}): string {
  const { customer, trips, payments, materials, vehicles } = input;
  const drivers = input.drivers || [];
  const brand = input.brandName || "GSM Suppliers";

  const rows: Row[] = [
    ...trips.map((t) => ({ kind: "trip" as const, ...t })),
    ...payments.map((p) => ({ kind: "payment" as const, ...p })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));

  const totalDebit = trips.reduce((s, t) => s + t.amount, 0);
  const totalCredit = payments.reduce((s, p) => s + p.amount, 0);
  const opening = Number(customer.openingBalance || 0);
  const advance = Number(customer.advancePayment || 0);
  const net = opening + totalDebit - advance - totalCredit;
  const from = rows.length ? formatDate(rows[0].date) : "—";
  const to = rows.length ? formatDate(rows[rows.length - 1].date) : "—";

  const materialName = (mid: string) =>
    materials.find((m) => m.id === mid)?.name || "—";

  const tableRows = rows
    .map((r) => {
      if (r.kind === "trip") {
        const siteCell = r.siteLandmark ? esc(r.siteLandmark) : "—";
        return `<tr>
          <td>${esc(formatDate(r.date))}</td>
          <td>${esc(r.dcNo || "—")}</td>
          <td>${esc(materialName(r.materialId))}</td>
          <td>${siteCell}</td>
          <td class="num">${r.quantity}</td>
          <td class="num">${esc(formatCurrency(r.rate))}</td>
          <td class="num debit">${esc(formatCurrency(r.amount))}</td>
          <td class="num"></td>
        </tr>`;
      }
      return `<tr class="pay-row">
        <td>${esc(formatDate(r.date))}</td>
        <td>—</td>
        <td class="credit">${esc(r.method || r.note || "Payment received")}</td>
        <td>—</td>
        <td class="num"></td>
        <td class="num"></td>
        <td class="num"></td>
        <td class="num credit">${esc(formatCurrency(r.amount))}</td>
      </tr>`;
    })
    .join("");

  const netLabel = net >= 0 ? `${esc(customer.name)} will give` : `${esc(customer.name)} advance`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(customer.name)} — Statement</title>
<style>
  * { box-sizing: border-box; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
  body { margin: 0; color: #0F172A; background: #fff; }
  .brand-bar { background: #1A365D; color: #fff; text-align: center; padding: 12px; font-weight: 800; letter-spacing: 0.5px; font-size: 16px; }
  .container { padding: 20px 24px; }
  h1 { text-align: center; font-size: 20px; margin: 0 0 4px; }
  .phone { text-align: center; color: #475569; font-size: 12px; }
  .range { text-align: center; color: #64748B; font-size: 12px; margin-bottom: 18px; }
  .summary { display: table; width: 100%; border: 1px solid #E2E8F0; border-radius: 8px; margin-bottom: 18px; }
  .summary .cell { display: table-cell; width: 25%; padding: 14px 10px; text-align: center; border-right: 1px solid #F1F5F9; vertical-align: middle; }
  .summary .cell:last-child { border-right: 0; }
  .summary .label { font-size: 10px; color: #64748B; letter-spacing: 0.6px; text-transform: uppercase; font-weight: 700; }
  .summary .val { font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace; font-size: 15px; font-weight: 800; margin-top: 4px; }
  .val.debit { color: #DC2626; }
  .val.credit { color: #16A34A; }
  .val.net { color: ${net >= 0 ? "#DC2626" : "#16A34A"}; font-size: 18px; }
  .net-hint { font-size: 10.5px; color: #64748B; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden; font-size: 12px; }
  th { background: #F1F5F9; color: #334155; text-align: left; padding: 8px; font-size: 10.5px; letter-spacing: 0.4px; text-transform: uppercase; border-bottom: 1px solid #E2E8F0; }
  td { padding: 8px; border-bottom: 1px solid #F1F5F9; vertical-align: middle; }
  td.num { font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace; text-align: right; white-space: nowrap; }
  td.debit { color: #DC2626; font-weight: 700; }
  td.credit { color: #16A34A; font-weight: 700; }
  td .sub { font-size: 10px; color: #64748B; margin-top: 2px; }
  .pay-row td { background: #F0FDF4; }
  .footer { margin-top: 24px; text-align: center; color: #94A3B8; font-size: 11px; }
  .save-btn { position: fixed; top: 14px; right: 14px; background: #1A365D; color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; font-weight: 800; font-size: 13px; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.15); }
  @media print { .save-btn { display: none; } }
</style>
</head>
<body>
  <button class="save-btn" onclick="window.print()">💾 Save as PDF</button>
  <div class="brand-bar">🏗 ${esc(brand)}</div>
  <div class="container">
    <h1>${esc(customer.name)} Statement</h1>
    ${customer.phone ? `<div class="phone">Phone Number : ${esc(customer.phone)}</div>` : ""}
    ${customer.address ? `<div class="phone">📍 ${esc(customer.address)}</div>` : ""}
    <div class="range">(${from} → ${to})</div>

    <div class="summary">
      <div class="cell"><div class="label">Total Debit(-)</div><div class="val debit">${esc(formatCurrency(totalDebit))}</div></div>
      <div class="cell"><div class="label">Total Credit(+)</div><div class="val credit">${esc(formatCurrency(totalCredit))}</div></div>
      <div class="cell">
        <div class="label">Net Balance</div>
        <div class="val net">${esc(formatCurrency(Math.abs(net)))}</div>
        <div class="net-hint">(${netLabel})</div>
      </div>
      <div class="cell"><div class="label">No. of trips</div><div class="val">${trips.length}</div></div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>DC No</th>
          <th>Item</th>
          <th>Site Location</th>
          <th style="text-align:right">Qty</th>
          <th style="text-align:right">Rate</th>
          <th style="text-align:right">Debit(-)</th>
          <th style="text-align:right">Credit(+)</th>
        </tr>
      </thead>
      <tbody>
        ${
          opening !== 0
            ? `<tr style="background:#EFF6FF;">
                <td>Opening</td>
                <td>—</td>
                <td style="color:#1A365D;font-weight:700;">Opening Balance</td>
                <td>—</td>
                <td class="num"></td>
                <td class="num"></td>
                <td class="num debit">${opening > 0 ? esc(formatCurrency(opening)) : ""}</td>
                <td class="num credit">${opening < 0 ? esc(formatCurrency(Math.abs(opening))) : ""}</td>
              </tr>`
            : ""
        }
        ${
          advance !== 0
            ? `<tr style="background:#F0FDF4;">
                <td>Advance</td>
                <td>—</td>
                <td style="color:#16A34A;font-weight:700;">Advance Payment</td>
                <td>—</td>
                <td class="num"></td>
                <td class="num"></td>
                <td class="num"></td>
                <td class="num credit">${esc(formatCurrency(advance))}</td>
              </tr>`
            : ""
        }
        ${tableRows || (opening === 0 && advance === 0 ? `<tr><td colspan="8" style="text-align:center; color:#94A3B8; padding:20px;">No transactions yet</td></tr>` : "")}
      </tbody>
    </table>

    <div class="footer">Generated by GSM Suppliers · Good Service &amp; Materials · ${esc(formatDate(new Date().toISOString()))}</div>
  </div>
</body>
</html>`;
}

export function buildStatementSummary(input: {
  brandName?: string;
  customer: Customer;
  trips: Trip[];
  payments: Payment[];
}): string {
  const brand = input.brandName || "GSM Suppliers";
  const { customer, trips, payments } = input;
  const totalDebit = trips.reduce((s, t) => s + t.amount, 0);
  const totalCredit = payments.reduce((s, p) => s + p.amount, 0);
  const opening = Number(customer.openingBalance || 0);
  const advance = Number(customer.advancePayment || 0);
  const net = opening + totalDebit - advance - totalCredit;
  const line = "-------------------";
  return [
    `*${brand} — Statement*`,
    `Customer: ${customer.name}`,
    customer.phone ? `Phone: ${customer.phone}` : "",
    line,
    `Total Debit(-): ₹${totalDebit.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Total Credit(+): ₹${totalCredit.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    opening ? `Opening Balance: ₹${Math.abs(opening).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${opening > 0 ? "(Dr)" : "(Cr)"}` : "",
    advance ? `Advance Paid: ₹${advance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "",
    line,
    `*Net Balance: ₹${Math.abs(net).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}*`,
    `_${net >= 0 ? `${customer.name} will give` : `${customer.name} gets refund`}_`,
    "",
    `Trips: ${trips.length}`,
    "",
    `— Sent from ${brand} Ledger`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function normalizePhoneForWhatsApp(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  // If it's a 10-digit Indian number, prepend 91
  return digits.length === 10 ? `91${digits}` : digits;
}

export async function shareToWhatsApp(input: {
  html: string;
  summary: string;
  phone?: string;
  filename: string;
}): Promise<void> {
  const { html, summary, phone, filename } = input;
  const encodedText = encodeURIComponent(summary);
  const waPhone = phone ? normalizePhoneForWhatsApp(phone) : "";

  if (Platform.OS === "web") {
    // Web: open WhatsApp with pre-filled text
    const waUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodedText}`
      : `https://wa.me/?text=${encodedText}`;
    const win = window.open(waUrl, "_blank");
    if (!win) window.location.href = waUrl;
    return;
  }

  // Native: generate PDF, then open the OS share sheet (user picks WhatsApp).
  // We also pre-open WhatsApp with a text summary as a fallback.
  try {
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        dialogTitle: filename,
        UTI: "com.adobe.pdf",
      });
      return;
    }
  } catch (e) {
    // Fall through to WhatsApp text share
  }
  // Fallback: open WhatsApp chat with text summary
  const waUrl = waPhone
    ? `whatsapp://send?phone=${waPhone}&text=${encodedText}`
    : `whatsapp://send?text=${encodedText}`;
  try {
    await Linking.openURL(waUrl);
  } catch {
    await Linking.openURL(
      waPhone
        ? `https://wa.me/${waPhone}?text=${encodedText}`
        : `https://wa.me/?text=${encodedText}`,
    );
  }
}

export async function sharePdf(html: string, filename: string): Promise<void> {
  // On web, open the statement in a new tab as a viewable page.
  // User can Save-as-PDF from the browser toolbar. No auto-print dialog.
  if (Platform.OS === "web") {
    try {
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const w = window.open(url, "_blank");
      if (!w) {
        // Popup blocked → navigate current tab.
        window.location.href = url;
      }
      // Revoke after a delay so the new tab has time to load.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      const w = window.open("", "_blank");
      if (w) {
        w.document.write(html);
        w.document.close();
      }
    }
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: filename,
      UTI: "com.adobe.pdf",
    });
  }
}
