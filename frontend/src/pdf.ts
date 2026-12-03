import { startLoading } from "./globalLoading";
import { isWalletOnlyExpense } from "./store";
import { beginTrustedNativeAction, withAppLockSuppressed } from "./AppLock";
import { pdfBrandParts, pdfLogoImgStyle, pdfLogoLayout } from "./pdfBrand";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  Attendance,
  Customer,
  Driver,
  Expense,
  Material,
  Payment,
  QuoteRecord,
  Trip,
  Vehicle,
} from "./types";
import { formatCurrency, formatDate, formatInvNo, formatDcNo } from "./store";

type Row =
  | ({ kind: "trip" } & Trip)
  | ({ kind: "payment" } & Payment)
  | ({ kind: "invoice" } & QuoteRecord);

function esc(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------- Automatic PDF file naming (client request, Oct 2026) ----------

/**
 * Sanitize one human name part (business / customer / doc no) into a
 * file-name-safe token: spaces and special characters become "_",
 * repeats collapse, edges trim. Unicode letters/numbers (incl. Telugu)
 * are preserved so real names stay readable.
 */
export function sanitizeFilePart(s: string): string {
  return (s || "")
    .normalize("NFKC")
    .replace(/→/g, "-")
    .replace(/[\\/:*?"<>|#%&{}$!'@+`=[\],;().\u20B9]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

/**
 * Build the final ".pdf" file name from parts like
 * (businessName, customerName, "GST-Invoice", "INV-029") —
 * e.g. "Prasara_Aggregates_ESSE_Infra_GST-Invoice_INV-029.pdf".
 * Empty/blank parts are skipped; falls back to "Document.pdf".
 */
export function docFileName(
  ...parts: (string | null | undefined)[]
): string {
  const clean = parts
    .map((p) => sanitizeFilePart(String(p || "")))
    .filter(Boolean);
  return `${clean.join("_") || "Document"}.pdf`;
}

/**
 * Generate the PDF and copy it into the cache directory UNDER ITS REAL
 * DISPLAY NAME. expo-print's printToFileAsync always produces a random
 * temp name — sharing that URI makes WhatsApp/Drive/Files show gibberish
 * ("Print 3f2a….pdf") regardless of dialogTitle. Copying to a properly
 * named file first makes the shared attachment carry our document name.
 */
export async function writeNamedPdf(
  html: string,
  filename: string,
): Promise<string> {
  // Global Loading Popup only while the file is generated — it closes
  // before the share sheet / print dialog opens.
  const stop = startLoading("Generating PDF...");
  try {
    return await writeNamedPdfInner(html, filename);
  } finally {
    stop();
  }
}

/**
 * Ask PDF viewers to open on the WHOLE first page (OpenAction /Fit,
 * single-page layout) instead of a zoomed-in fit-width view. Users can
 * still pinch-zoom. Best effort — the file stays untouched on any error.
 */
async function fitWholePage(fileUri: string): Promise<void> {
  try {
    const { PDFDocument, PDFName } = await import("pdf-lib");
    const b64 = await FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64 });
    const doc = await PDFDocument.load(b64, { updateMetadata: false });
    const first = doc.getPage(0);
    const ctx = doc.context;
    doc.catalog.set(PDFName.of("OpenAction"), ctx.obj([first.ref, PDFName.of("Fit")]));
    doc.catalog.set(PDFName.of("PageLayout"), PDFName.of("SinglePage"));
    doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseNone"));
    const out = await doc.saveAsBase64();
    await FileSystem.writeAsStringAsync(fileUri, out, { encoding: FileSystem.EncodingType.Base64 });
  } catch (e) {
    console.warn("fitWholePage skipped", e);
  }
}


async function writeNamedPdfInner(html: string, filename: string): Promise<string> {
  const { uri } = await Print.printToFileAsync({ html, base64: false, width: 595, height: 842 });
  try {
    const dir = FileSystem.cacheDirectory;
    if (!dir) return uri;
    const target = dir + filename;
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(
      () => {},
    );
    await FileSystem.copyAsync({ from: uri, to: target });
    await fitWholePage(target);
    return target;
  } catch {
    return uri;
  }
}

export function buildLedgerHTML(input: {
  brandName?: string;
  brandLogo?: string;
  customer: Customer;
  trips: Trip[];
  payments: Payment[];
  /** GST invoices for this customer — shown as debit rows; trips already
   *  billed on an invoice are excluded so nothing double-counts. */
  invoices?: QuoteRecord[];
  materials: Material[];
  vehicles: Vehicle[];
  drivers?: { id: string; name: string }[];
  /** Show the small POD Front photo under trip rows (default ON). */
  showPod?: boolean;
}): string {
  const { customer, payments, materials } = input;
  const invoices = input.invoices || [];
  // Trips already billed on a GST invoice are superseded by the invoice row.
  const trips = input.trips.filter((t) => !t.invoicedInInvoiceId);
  const brand = input.brandName || "LoadMaster";
  // Statement header always shows Logo (left) + Business Name beside it.
  const logo = input.brandLogo || "";

  // Chronological (oldest → newest) so the running Balance column reads
  // top-down like the reference Khatabook statement.
  const rows: Row[] = [
    ...trips.map((t) => ({ kind: "trip" as const, ...t })),
    ...payments.map((p) => ({ kind: "payment" as const, ...p })),
    ...invoices.map((q) => ({ kind: "invoice" as const, ...q })),
  ].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return ((a as any).createdAt || "") < ((b as any).createdAt || "") ? -1 : 1;
  });

  const invoiceDebit = invoices.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const totalDebit =
    trips.reduce((s, t) => s + t.amount, 0) + invoiceDebit;
  const totalCredit = payments.reduce((s, p) => s + p.amount, 0);
  const opening = Number(customer.openingBalance || 0);
  const advance = Number(customer.advancePayment || 0);
  // Credit side includes the advance (matches the app's "YOU GOT").
  const creditShown = totalCredit + advance;
  const net = opening + totalDebit - creditShown;
  const from = rows.length ? formatDate(rows[0].date) : "—";
  const to = rows.length ? formatDate(rows[rows.length - 1].date) : "—";

  const materialName = (mid: string, fallback?: string) =>
    materials.find((m) => m.id === mid)?.name || fallback || "—";

  const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const p2 = (n: number) =>
    n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dayMon = (iso: string) => formatDate(iso);

  // One display row per transaction, carrying its running balance.
  type DRow = {
    dateLabel: string;
    details: string;
    bill: boolean;
    /** POD Front photo shown as a small thumbnail (Jun 2026). */
    pod?: string;
    /** Trip rows only — material + qty×rate, and site, for the 2-line layout. */
    main?: string;
    site?: string;
    /** Online bill page — used by the saved PDF where popups can't run. */
    link?: string;
    debit: number;
    credit: number;
    balAfter: number;
  };
  // POD Front photo of a trip — the photo tagged "Front", else the first
  // POD photo, else the legacy single podPhoto.
  const podFront = (t: Trip): string | undefined => {
    const list = (t.podPhotos || []).filter(Boolean);
    const fi = (t.podPhotoLabels || []).indexOf("Front");
    return (fi >= 0 ? list[fi] : undefined) || list[0] || t.podPhoto || undefined;
  };
  let bal = opening;
  const toDRow = (r: Row): DRow => {
    if (r.kind === "trip") {
      const site =
        (r.siteLandmark || r.siteLocation || r.deliveryAddress || "").trim();
      const qtyRate =
        r.quantity != null
          ? ` (QTY: ${r.quantity} × ${formatCurrency(Number(r.rate) || 0)})`
          : "";
      bal += r.amount;
      return {
        dateLabel: dayMon(r.date),
        details: `${materialName(r.materialId, r.materialName)}${qtyRate}${site ? ` ${site}` : ""}`,
        // Customer statement shows ONLY the trip's POD photo — purchase
        // (bill / weigh-slip) photos never appear here.
        bill: false,
        pod: input.showPod === false ? undefined : podFront(r),
        link: BILL_BASE
          ? `${BILL_BASE}/api/public/bill/${encodeURIComponent(r.id)}?k=${encodeURIComponent((r as any).createdAt || "")}`
          : undefined,
        main: `${materialName(r.materialId, r.materialName)}${r.quantity != null ? ` (QTY: ${r.quantity} × ${formatCurrency(Number(r.rate) || 0)})` : ""}`,
        site,
        debit: r.amount,
        credit: 0,
        balAfter: bal,
      };
    }
    if (r.kind === "invoice") {
      bal += Number(r.total) || 0;
      return {
        dateLabel: dayMon(r.date),
        details: `${formatInvNo(r.number)} (${r.items.length} item${r.items.length === 1 ? "" : "s"})`,
        bill: false,
        debit: Number(r.total) || 0,
        credit: 0,
        balAfter: bal,
      };
    }
    bal -= r.amount;
    return {
      dateLabel: dayMon(r.date),
      details: (r as any).isCreditNote
        ? `Credit Note ${r.receiptNo || ""} · ${((r as any).note || "").trim()}`
        : ((r as any).note || r.method || "Payment received").trim(),
      bill: false,
      debit: 0,
      credit: r.amount,
      balAfter: bal,
    };
  };

  const balCell = (v: number) =>
    `<td class="bal ${v >= 0 ? "dr" : "cr"}">${p2(Math.abs(v))} ${v >= 0 ? "Dr" : "Cr"}</td>`;

  // Advance rides as the very first credit row (it has no date of its
  // own), so the running balance stays honest.
  const openingRowsHtml =
    (opening !== 0
      ? `<tr>
          <td class="dt">${rows.length ? esc(dayMon(rows[0].date)) : "—"}</td>
          <td class="det opn">Opening Balance</td>
          <td class="num d"></td>
          <td class="num c"></td>
          ${balCell(opening)}
        </tr>`
      : "") +
    (advance !== 0
      ? (() => {
          bal -= advance;
          return `<tr>
          <td class="dt">—</td>
          <td class="det adv">Advance Payment</td>
          <td class="num d"></td>
          <td class="num c">${p2(advance)}</td>
          ${balCell(bal)}
        </tr>`;
        })()
      : "");

  // Month-wise grouping with per-month totals (reference layout).
  const groups = new Map<string, DRow[]>();
  rows.forEach((r) => {
    const k = (r.date || "").slice(0, 7); // YYYY-MM
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(toDRow(r));
  });
  const groupKeys = [...groups.keys()].sort();

  // Every trip row: line 1 = material (qty × rate), line 2 = 🏢 site +
  // "View Bill". In the app preview the bill opens in a centre popup (JS
  // below); in the saved PDF the link opens the online bill page instead.
  const bills: string[] = [];
  const detCell = (r: DRow) => {
    const tick = r.bill ? ' <span class="billicon">✓</span>' : "";
    if (!r.main) return `${esc(r.details)}${tick}`;
    const hasBill = !!(r.pod && /^(data:image\/|https?:\/\/)/.test(r.pod));
    const idx = bills.length;
    if (hasBill) bills.push(r.pod!);
    return `${esc(r.main)}${tick}<div class="sub-line"><span class="site">🏢 ${esc(r.site || "—")}</span>${
      hasBill ? `<a class="viewbill" data-bill="${idx}" href="${esc(r.link || "#")}">View POD</a>` : ""
    }</div>`;
  };

  const groupsHtml = groupKeys
    .map((k) => {
      const list = groups.get(k)!;
      const d = new Date(`${k}-01T00:00:00`);
      const mLabel = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      const mDebit = list.reduce((s, r) => s + r.debit, 0);
      const mCredit = list.reduce((s, r) => s + r.credit, 0);
      const head = `<tr class="mhead">
        <td class="dt">${esc(list[0].dateLabel)}</td>
        <td class="det mname">${esc(mLabel)}</td>
        <td class="num d"></td>
        <td class="num c"></td>
        <td class="bal"></td>
      </tr>`;
      const body = list
        .map(
          (r) => `<tr>
        <td class="dt">${esc(r.dateLabel)}</td>
        <td class="det">${detCell(r)}</td>
        <td class="num d">${r.debit ? p2(r.debit) : ""}</td>
        <td class="num c">${r.credit ? p2(r.credit) : ""}</td>
        ${balCell(r.balAfter)}
      </tr>`,
        )
        .join("");
      const total = `<tr class="mtotal">
        <td class="dt"></td>
        <td class="det">${esc(mLabel.split(" ")[0])} Total</td>
        <td class="num d">${mDebit ? p2(mDebit) : "0.00"}</td>
        <td class="num c">${mCredit ? p2(mCredit) : "0.00"}</td>
        <td class="bal"></td>
      </tr>`;
      return head + body + total;
    })
    .join("");

  const emptyHtml =
    rows.length === 0
      ? `<tr><td colspan="5" style="text-align:center; color:#94A3B8; padding:20px;">No transactions yet</td></tr>`
      : "";

  const netLabel = net >= 0 ? `${customer.name} will give` : `${customer.name} advance`;
  const now = new Date();
  const genTime = `${((now.getHours() + 11) % 12) + 1}:${String(now.getMinutes()).padStart(2, "0")} ${now.getHours() >= 12 ? "PM" : "AM"}`;
  const genDate = formatDate(now);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=720, initial-scale=1"/>
<title>${esc(customer.name)} — Statement</title>
<style>
  * { box-sizing: border-box; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
  body { margin: 0; color: #0F172A; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-variant-numeric: tabular-nums; font-size: 11px; line-height: 1.4; }
  .container { padding: 20px 24px 24px; }
  .brand-strip { height: 6px; background: #1A365D; border-bottom: 2px solid #FDB913; border-radius: 2px; margin-bottom: 14px; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; padding-bottom: 10px; border-bottom: 2px solid #0F172A; }
  .top .left { display: flex; align-items: center; gap: 10px; }
  .brand-logo { width: 40px; height: 40px; flex-shrink: 0; object-fit: contain; border-radius: 6px; }
  .brand { font-size: 18px; font-weight: 800; letter-spacing: 0.3px; margin: 0; }
  .kicker { font-size: 9px; font-weight: 700; letter-spacing: 1.4px; color: #64748B; text-transform: uppercase; margin-top: 2px; }
  .period { text-align: right; font-size: 10px; color: #475569; }
  .period b { display: block; color: #0F172A; font-size: 11px; white-space: nowrap; }
  .party { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 14px; }
  .party .name { font-size: 14px; font-weight: 700; margin-top: 2px; }
  .muted { color: #64748B; font-size: 10px; }
  .due { text-align: right; }
  .due b { display: block; font-size: 16px; white-space: nowrap; color: ${net >= 0 ? "#DC2626" : "#16A34A"}; }
  .sum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
  .sum > div { border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px 10px; min-width: 0; }
  .sum span { display: block; font-size: 9px; font-weight: 600; color: #64748B; text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; }
  .sum b { display: block; font-size: 13px; margin-top: 3px; white-space: nowrap; text-align: right; }
  .sum i { display: block; font-style: normal; font-size: 9px; color: #94A3B8; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sum .acc { border-color: ${net >= 0 ? "#FCA5A5" : "#86EFAC"}; background: ${net >= 0 ? "#FEF2F2" : "#F0FDF4"}; }
  .sum .acc b { color: ${net >= 0 ? "#DC2626" : "#16A34A"}; }
  .entries-line { font-size: 10px; color: #64748B; font-weight: 600; margin: 0 0 6px 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
  thead { display: table-header-group; }
  th { background: #F1F5F9; color: #334155; text-align: left; padding: 7px 8px; font-size: 9px; letter-spacing: 0.6px; font-weight: 700; text-transform: uppercase; border-top: 1px solid #CBD5E1; border-bottom: 1px solid #CBD5E1; }
  th.numh, td.num { text-align: right; }
  th.balh, td.bal { text-align: right; }
  td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  col.c-date { width: 14%; }
  col.c-det { width: 38%; }
  col.c-debit { width: 15%; }
  col.c-credit { width: 15%; }
  col.c-bal { width: 18%; }
  td.dt { color: #334155; white-space: nowrap; }
  td.det { color: #0F172A; word-break: break-word; }
  td.num { white-space: nowrap; }
  td.d { color: #0F172A; }
  td.c { color: #15803D; }
  td.bal { font-weight: 700; white-space: nowrap; }
  td.bal.dr { color: #DC2626; }
  td.bal.cr { color: #16A34A; }
  .mhead td { background: #F8FAFC; }
  .mhead .mname { font-weight: 800; color: #334155; text-transform: uppercase; font-size: 10px; letter-spacing: 0.6px; }
  .mtotal td { font-weight: 700; color: #334155; border-bottom: 1px solid #CBD5E1; }
  .gtotal td { background: #F8FAFC; font-weight: 800; border-top: 1.5px solid #0F172A; border-bottom: 1.5px solid #0F172A; }
  .opn { color: #0F172A; font-weight: 600; }
  .adv { color: #16A34A; font-weight: 600; }
  .billicon { color: #16A34A; font-weight: 800; }
  .sub-line { display: flex; align-items: center; gap: 12px; margin-top: 2px; font-size: 9.5px; color: #64748B; }
  .sub-line .site { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .viewbill { color: #1A365D; font-weight: 700; text-decoration: none; border: 1px solid #CBD5E1; border-radius: 4px; padding: 0 6px; white-space: nowrap; }
  .bm { display: none; position: fixed; inset: 0; background: rgba(15,23,42,0.6); z-index: 50; align-items: center; justify-content: center; padding: 20px; }
  .bm.open { display: flex; }
  .bm .card { background: #fff; border-radius: 12px; padding: 12px; max-width: 92vw; max-height: 86vh; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .bm img { max-width: 100%; max-height: 72vh; object-fit: contain; border-radius: 6px; }
  .bm .na { padding: 28px 24px; color: #64748B; font-size: 13px; font-weight: 600; }
  .bm .close { background: #1A365D; color: #fff; border: 0; border-radius: 8px; padding: 9px 22px; font-weight: 700; font-size: 13px; cursor: pointer; }
  @media print { .bm { display: none !important; } }
  .footer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #E2E8F0; color: #94A3B8; font-size: 9px; display: flex; justify-content: space-between; align-items: center; }
  .save-btn { position: fixed; bottom: 14px; right: 14px; background: #1A365D; color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; font-weight: 800; font-size: 13px; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.15); }
  @media print { .save-btn { display: none; } }
  @page { size: A4 portrait; margin: 10mm; }
</style>
</head>
<body>
  <button class="save-btn" onclick="window.print()">💾 Save as PDF</button>
  <div class="container">
    <div class="brand-strip"></div>
    <div class="top">
      <div class="left">
        ${logo ? `<img class="brand-logo" src="${esc(logo)}" alt="logo"/>` : ""}
        <div><h1 class="brand">${esc(brand)}</h1><div class="kicker">Customer Statement</div></div>
      </div>
      <div class="period">Statement Period<b>${esc(from)} – ${esc(to)}</b></div>
    </div>
    <div class="party">
      <div><div class="kicker">Statement For</div><div class="name">${esc(customer.name)}</div>${customer.phone ? `<div class="muted">Mobile: ${esc(customer.phone)}</div>` : ""}</div>
      <div class="due"><div class="kicker">Net Balance</div><b>₹${p2(Math.abs(net))}</b><div class="muted">${esc(netLabel)}</div></div>
    </div>
    <div class="sum">
      <div><span>Opening Balance</span><b>₹${p2(Math.abs(opening))}</b><i>on ${esc(from)}</i></div>
      <div><span>Total Debit(-)</span><b>₹${p2(totalDebit)}</b></div>
      <div><span>Total Credit(+)</span><b>₹${p2(creditShown)}</b></div>
      <div class="acc"><span>Net Balance</span><b>₹${p2(Math.abs(net))}</b><i>${esc(netLabel)}</i></div>
    </div>

    <div class="entries-line">No. of Entries: ${rows.length} (All)</div>
    <table>
      <colgroup>
        <col class="c-date"/><col class="c-det"/><col class="c-debit"/><col class="c-credit"/><col class="c-bal"/>
      </colgroup>
      <thead>
        <tr>
          <th>Date</th>
          <th>Details</th>
          <th class="numh">Debit(-)</th>
          <th class="numh">Credit(+)</th>
          <th class="balh">Balance</th>
        </tr>
      </thead>
      <tbody>
        ${openingRowsHtml}
        ${groupsHtml}
        ${emptyHtml}
        ${
          rows.length > 0
            ? `<tr class="gtotal">
                <td class="dt"></td>
                <td class="det">Grand Total</td>
                <td class="num d">${p2(totalDebit)}</td>
                <td class="num c">${p2(creditShown)}</td>
                ${balCell(net)}
              </tr>`
            : ""
        }
      </tbody>
    </table>

    <div class="footer"><span>Generated on ${esc(genDate)}, ${esc(genTime)}</span><span>LoadMaster</span></div>
  </div>
  <div class="bm" id="bm" onclick="if(event.target===this)this.classList.remove('open')">
    <div class="card"><div id="bmBody"></div><button class="close" onclick="document.getElementById('bm').classList.remove('open')">Close</button></div>
  </div>
  <script>
    (function(){
      var BILLS = ${JSON.stringify(bills).replace(/</g, "\\u003c")};
      document.addEventListener("click", function(e){
        var a = e.target && e.target.closest ? e.target.closest("a.viewbill") : null;
        if (!a) return;
        e.preventDefault();
        var src = BILLS[Number(a.getAttribute("data-bill"))];
        if (!src) return;
        var body = document.getElementById("bmBody");
        body.innerHTML = "";
        var img = document.createElement("img"); img.src = src; img.alt = "POD"; body.appendChild(img);
        document.getElementById("bm").classList.add("open");
      });
    })();
  </script>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* GST Statement of Accounts — Zoho-style running-balance statement.   */
/* Used for GST-registered customers instead of the trip ledger.       */
/* ------------------------------------------------------------------ */

/** DD/MM/YYYY like the reference statement. */
function fmtDmy(iso: string): string {
  return formatDate(iso);
}

export function buildGstStatementHTML(input: {
  business: {
    name: string;
    address: string;
    gstin: string;
    phone: string;
    email: string;
    logo?: string;
  };
  customer: Customer;
  invoices: QuoteRecord[];
  payments: Payment[];
  /** paymentId → FIFO breakdown (from getCustomerAllocations). */
  allocations: Record<string, { invoiceId: string; number: string; amount: number }[]>;
  /** e.g. "01-04-2026 To 31-03-2027" */
  rangeLabel: string;
}): string {
  const { business: biz, customer, invoices, payments, allocations } = input;
  const opening = Number(customer.openingBalance || 0);
  const advance = Number(customer.advancePayment || 0);
  const invoiced = invoices.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const paidRows = payments.filter((p) => !(p as any).isCreditNote);
  const credited = payments.filter((p) => (p as any).isCreditNote).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const paid = paidRows.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const balanceDue = +(opening + invoiced - advance - paid - credited).toFixed(2);
  const rangeStart = input.rangeLabel.split(" To ")[0] || "";

  // Chronological transaction rows (same ordering as the allocation FIFO).
  type SRow =
    | ({ kind: "invoice" } & QuoteRecord)
    | ({ kind: "payment" } & Payment);
  const txns: SRow[] = [
    ...invoices.map((q) => ({ kind: "invoice" as const, ...q })),
    ...payments.map((p) => ({ kind: "payment" as const, ...p })),
  ].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    // Same day: invoice before its payment, so the running balance
    // never dips negative when both happen on one date.
    if (a.kind !== b.kind) return a.kind === "invoice" ? -1 : 1;
    return (a.createdAt || "") < (b.createdAt || "") ? -1 : 1;
  });

  let running = opening - advance;
  const bodyRows: string[] = [];
  // Opening row — always shown, like the reference.
  bodyRows.push(`<tr>
    <td>${esc(rangeStart)}</td>
    <td>***Opening Balance***</td>
    <td></td>
    <td class="amt">${opening ? opening.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00"}</td>
    <td class="amt"></td>
    <td class="amt bal">${(opening).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
  </tr>`);
  if (advance !== 0) {
    bodyRows.push(`<tr>
      <td>${esc(rangeStart)}</td>
      <td>Payment Received</td>
      <td>Advance Payment</td>
      <td class="amt"></td>
      <td class="amt">${advance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      <td class="amt bal">${running.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
    </tr>`);
  }
  for (const r of txns) {
    if (r.kind === "invoice") {
      running = +(running + (Number(r.total) || 0)).toFixed(2);
      bodyRows.push(`<tr>
        <td>${esc(fmtDmy(r.date))}</td>
        <td>${/^BOS/i.test(r.number || "") ? "Bill of Supply" : "Tax Invoice"}</td>
        <td>${esc(formatInvNo(r.number))} - due on ${esc(fmtDmy(r.date))}</td>
        <td class="amt">${(Number(r.total) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="amt"></td>
        <td class="amt bal">${running.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`);
    } else {
      running = +(running - (Number(r.amount) || 0)).toFixed(2);
      if ((r as any).isCreditNote) {
        bodyRows.push(`<tr>
        <td>${esc(fmtDmy(r.date))}</td>
        <td>Credit Note</td>
        <td>${esc(r.receiptNo || "")}<br/>${esc(r.note || "")}</td>
        <td class="amt"></td>
        <td class="amt">${(Number(r.amount) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="amt bal">${running.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`);
        continue;
      }
      const allocs = allocations[r.id] || [];
      const allocLines = allocs
        .map(
          (a) =>
            `₹${a.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for payment of ${esc(formatInvNo(a.number))}`,
        )
        .join("<br/>");
      bodyRows.push(`<tr>
        <td>${esc(fmtDmy(r.date))}</td>
        <td>Payment Received</td>
        <td>${esc(r.method || "Payment")}${allocLines ? "<br/>" + allocLines : '<br/><span style="color:#777">Advance — not applied to any invoice yet</span>'}</td>
        <td class="amt"></td>
        <td class="amt">${(Number(r.amount) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="amt bal">${running.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`);
    }
  }

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=760, initial-scale=1"/>
<title>Statement of Accounts — ${esc(customer.name)}</title>
<style>
  * { box-sizing: border-box; font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; }
  body { margin: 0; color: #333; background: #fff; font-size: 12.5px; -webkit-text-size-adjust: 100%; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .container { padding: 36px 44px; max-width: 860px; margin: 0 auto; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .brand-logo { width: 110px; object-fit: contain; }
  .brand-fallback { line-height: 1; }
  .brand-fallback .lm { font-weight: 900; font-size: 28px; letter-spacing: 0.4px; }
  .brand-fallback .lm1 { color: #1A365D; }
  .brand-fallback .lm2 { color: #F59E0B; }
  .biz { text-align: right; font-size: 12.5px; line-height: 1.55; word-break: break-word; }
  .biz .name { font-weight: 800; }
  .to { margin-top: 26px; font-size: 12.5px; line-height: 1.5; flex: 1 1 260px; min-width: 0; word-break: break-word; }
  .to .lbl { color: #555; }
  .to .cname { font-weight: 800; font-size: 13px; }
  .mid { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 8px; gap: 16px; flex-wrap: wrap; }
  /* Statement title + period + Account Summary: one right-aligned block. */
  .stmt-title { text-align: right; margin-left: auto; margin-top: 26px; flex: 0 0 auto; width: 340px; max-width: 100%; }
  .stmt-title h1 { font-size: 22px; font-weight: 800; margin: 0; border-bottom: 3px solid #333; display: inline-block; padding-bottom: 4px; }
  .stmt-title .range { font-size: 12.5px; margin-top: 6px; }
  .summary { margin-left: auto; margin-top: 14px; width: 340px; max-width: 100%; border-collapse: collapse; }
  .summary th { background: #EDEDED; text-align: left; padding: 8px 10px; font-size: 12px; }
  .summary td { padding: 8px 10px; font-size: 12.5px; text-align: left; }
  .summary .v { text-align: right; }
  .summary .due td { font-weight: 800; border-top: 2px solid #333; }
  table.stmt { width: 100%; border-collapse: collapse; margin-top: 22px; }
  .stmt th { background: #3A3A3A; color: #fff; text-align: left; padding: 9px 10px; font-size: 12px; }
  .stmt th.amt, .stmt td.amt { text-align: right; }
  .stmt td { padding: 9px 10px; font-size: 12px; vertical-align: top; line-height: 1.5; }
  .stmt tbody tr:nth-child(even) { background: #F5F5F5; }
  .stmt td.bal { font-weight: 400; }
  .due-line { text-align: right; margin-top: 16px; font-size: 13px; }
  .due-line b { margin-right: 60px; }
  .due-line span { font-weight: 800; }
  .powered { margin-top: 60px; padding-top: 10px; border-top: 1px solid #E5E7EB; color: #888; font-size: 10.5px; display: flex; justify-content: space-between; }
  .save-btn { position: fixed; bottom: 12px; right: 12px; background: #1A365D; color: #fff; border: 0; padding: 8px 13px; border-radius: 999px; font-weight: 800; font-size: 11.5px; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,0.22); z-index: 10; }
  @media (max-width: 640px) {
    .container { padding: 16px 12px; }
    .head { flex-wrap: wrap; }
    .biz { text-align: right; width: 100%; margin-top: 10px; }
    .stmt-title { margin-top: 18px; }
    .summary { width: 100%; }
    .stmt th, .stmt td { padding: 6px 5px; font-size: 10.5px; }
  }
  @page { size: A4 portrait; margin: 12mm 10mm; }
  table.stmt { table-layout: fixed; }
  .stmt td, .stmt th { word-wrap: break-word; overflow-wrap: anywhere; }
  @media print {
    .save-btn { display: none; }
    html, body { width: auto; font-size: 11px; }
    .container { padding: 0; max-width: none; width: 100%; }
    .stmt th, .stmt td { padding: 6px 6px; font-size: 10.5px; }
  }
</style>
</head>
<body>
  <button class="save-btn" onclick="window.print()">💾 Save as PDF</button>
  <div class="container">
    <div class="head">
      <div>
        ${pdfBrandParts(!!biz.logo).showLogo
          ? `<img class="brand-logo" style="${pdfLogoImgStyle(pdfLogoLayout().size, "left")}" src="${esc(biz.logo || "")}" />`
          : ""}
      </div>
      <div class="biz">
        ${pdfBrandParts(!!biz.logo).showName ? `<div class="name">${esc(biz.name)}</div>` : ""}
        ${biz.address ? esc(biz.address).replace(/\n/g, "<br/>") : ""}
        ${biz.gstin ? `<div>GSTIN ${esc(biz.gstin)}</div>` : ""}
        ${biz.phone ? `<div>${esc(biz.phone)}</div>` : ""}
        ${biz.email ? `<div>${esc(biz.email)}</div>` : ""}
      </div>
    </div>

    <div class="mid">
      <div class="to">
        <div class="lbl">To</div>
        <div class="cname">${esc(customer.name.toUpperCase())}</div>
        ${customer.address ? `<div>${esc(customer.address).replace(/\n/g, "<br/>")}</div>` : ""}
        ${customer.gstin ? `<div>GSTIN ${esc(customer.gstin)}</div>` : ""}
      </div>
      <div class="stmt-title">
        <h1>Statement of Accounts</h1>
        <div class="range">${esc(input.rangeLabel)}</div>
        <table class="summary">
          <tr><th colspan="2">Account Summary</th></tr>
          <tr><td>Opening Balance</td><td class="v">₹ ${opening.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>
          <tr><td>Invoiced Amount</td><td class="v">₹ ${invoiced.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>
          <tr><td>Amount Paid</td><td class="v">₹ ${(paid + advance).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>
          ${credited ? `<tr><td>Credit Notes</td><td class="v">₹ ${credited.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>` : ""}
          <tr class="due"><td>Balance Due</td><td class="v">₹ ${balanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>
        </table>
      </div>
    </div>

    <table class="stmt">
      <thead>
        <tr>
          <th style="width:14%;">Date</th>
          <th style="width:15%;">Transactions</th>
          <th style="width:29%;">Details</th>
          <th class="amt" style="width:14%;">Amount</th>
          <th class="amt" style="width:14%;">Payments</th>
          <th class="amt" style="width:14%;">Balance</th>
        </tr>
      </thead>
      <tbody>${bodyRows.join("")}</tbody>
    </table>

    <div class="due-line"><b>Balance Due</b> <span>₹ ${balanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>

    <div class="powered"><span>Generated by ${esc(biz.name)}</span><span>1</span></div>
  </div>
</body>
</html>`;
}

export function buildGstStatementSummary(input: {
  brandName?: string;
  customer: Customer;
  invoices: QuoteRecord[];
  payments: Payment[];
  rangeLabel: string;
}): string {
  const brand = input.brandName || "LoadMaster";
  const { customer, invoices, payments } = input;
  const opening = Number(customer.openingBalance || 0);
  const advance = Number(customer.advancePayment || 0);
  const invoiced = invoices.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const paid = payments.filter((p) => !(p as any).isCreditNote).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const credited = payments.filter((p) => (p as any).isCreditNote).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const due = opening + invoiced - advance - paid - credited;
  const f = (n: number) =>
    `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const line = "-------------------";
  return [
    `*${brand} — Statement of Accounts*`,
    `Customer: ${customer.name}`,
    customer.gstin ? `GSTIN: ${customer.gstin}` : "",
    input.rangeLabel,
    line,
    `Opening Balance: ${f(opening)}`,
    `Invoiced Amount: ${f(invoiced)}`,
    `Amount Paid: ${f(paid + advance)}`,
    credited ? `Credit Notes: ${f(credited)}` : "",
    line,
    `*Balance Due: ${f(due)}*`,
    "",
    `— Sent from ${brand}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildStatementSummary(input: {  brandName?: string;
  customer: Customer;
  trips: Trip[];
  payments: Payment[];
  /** GST invoices — counted in the debit total; invoiced trips excluded. */
  invoices?: QuoteRecord[];
}): string {
  const brand = input.brandName || "LoadMaster";
  const { customer, payments } = input;
  const invoices = input.invoices || [];
  const trips = input.trips.filter((t) => !t.invoicedInInvoiceId);
  const invoiceDebit = invoices.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const totalDebit = trips.reduce((s, t) => s + t.amount, 0) + invoiceDebit;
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
    `Trips: ${trips.length + invoices.reduce((s, q) => s + (q.items?.length || 0), 0)}`,
    invoices.length ? `Invoices: ${invoices.length}` : "",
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
    beginTrustedNativeAction();
    const win = window.open(waUrl, "_blank");
    if (!win) window.location.href = waUrl;
    return;
  }

  // Native: generate PDF (named so the attachment shows the real
  // document name), then open the OS share sheet (user picks WhatsApp).
  // We also pre-open WhatsApp with a text summary as a fallback.
  try {
    const uri = await writeNamedPdf(html, filename);
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await withAppLockSuppressed(() => Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        dialogTitle: filename,
        UTI: "com.adobe.pdf",
      }));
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
    beginTrustedNativeAction();
    await (Linking.openURL(waUrl));
  } catch {
    beginTrustedNativeAction();
    await (Linking.openURL(
      waPhone
        ? `https://wa.me/${waPhone}?text=${encodedText}`
        : `https://wa.me/?text=${encodedText}`,
    ));
  }
}

/** One photo per A4 page, captioned with invoice no. + customer. */
export function buildPodPhotosHTML(input: {
  heading: string;
  photos: { uri: string; title?: string }[];
}): string {
  const pages = input.photos
    .map(
      (p, i) => `<section class="pg">
  <div class="cap"><b>${esc(input.heading)}</b><span>${esc(p.title || `Photo ${i + 1}`)} · ${i + 1}/${input.photos.length}</span></div>
  <div class="ph"><img src="${esc(p.uri)}" alt="POD"/></div>
</section>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
  @page { size: A4; margin: 12mm; }
  body { margin: 0; font-family: -apple-system, Roboto, Arial, sans-serif; color: #0F172A; }
  .pg { page-break-after: always; display: flex; flex-direction: column; height: 260mm; }
  .pg:last-child { page-break-after: auto; }
  .cap { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; padding-bottom: 8px; border-bottom: 1px solid #E2E8F0; margin-bottom: 10px; }
  .cap span { color: #64748B; }
  .ph { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .ph img { max-width: 100%; max-height: 240mm; object-fit: contain; }
</style></head><body>${pages}</body></html>`;
}

/** Share all POD / Bill photos of an invoice as ONE PDF (WhatsApp etc.). */
export async function sharePodPhotos(input: {
  heading: string;
  photos: { uri: string; title?: string }[];
  filename: string;
}): Promise<void> {
  const html = buildPodPhotosHTML(input);
  if (Platform.OS === "web") return sharePdf(html, input.filename);
  await shareToWhatsApp({
    html,
    summary: `${input.heading} — POD / Bill photos (${input.photos.length})`,
    filename: input.filename,
  });
}

/**
 * PRINT path — opens the system printer picker instead of the share
 * sheet. Native: expo-print's printAsync shows the Android print
 * service / iOS AirPrint dialog with the printer list. Web: opens the
 * bill in a new tab and triggers the browser's print dialog.
 */
export async function printPdf(html: string, filename: string): Promise<void> {
  if (Platform.OS === "web") {
    try {
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const w = window.open(url, "_blank");
      if (!w) {
        window.location.href = url;
        return;
      }
      // Give the (font-heavy) bill a moment to render, then open the
      // browser print dialog with the printer list.
      setTimeout(() => {
        try {
          w.focus();
          w.print();
        } catch {
          /* noop */
        }
      }, 1200);
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch {
      const w = window.open("", "_blank");
      if (w) {
        w.document.write(html);
        w.document.close();
        w.focus();
        w.print();
      }
    }
    return;
  }
  void filename;
  await withAppLockSuppressed(() => Print.printAsync({ html }));
}

/**
 * DOWNLOAD path — a real file save, not just the share sheet.
 *  • Android: saves into a folder the user picks ONCE (e.g. Download) via
 *    the Storage Access Framework; the folder is remembered. If the user
 *    cancels the folder picker we fall back to the share sheet.
 *  • iOS: share sheet ("Save to Files").  • Web: same tab as sharePdf.
 * Returns "saved" | "shared" so the caller can show the right toast.
 * Throws on real failures (caller shows an error instead of failing
 * silently — some phones previously did "nothing").
 */
const SAVE_DIR_KEY = "gsm:pdfSaveDirUri";
const BILL_BASE = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");
export async function downloadPdf(html: string, filename: string): Promise<"saved" | "shared"> {
  if (Platform.OS !== "android") {
    if (Platform.OS !== "web" && !(await Sharing.isAvailableAsync())) {
      throw new Error("Saving is not available on this phone");
    }
    await sharePdf(html, filename);
    return "shared";
  }
  const uri = await writeNamedPdf(html, filename);
  try {
    return await saveViaSAF(uri, filename);
  } catch (e) {
    // Some phones reject the native folder/file calls (e.g. "Call to function
    // 'ExponentFileSystem…' has been rejected"). Never dead-end: hand the
    // file to the share sheet so the user can still save it.
    console.warn("SAF save failed, falling back to share sheet", e);
    await AsyncStorage.removeItem(SAVE_DIR_KEY).catch(() => {});
    if (!(await Sharing.isAvailableAsync())) throw e;
    await withAppLockSuppressed(() => Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: filename, UTI: "com.adobe.pdf" }));
    return "shared";
  }
}

async function saveViaSAF(uri: string, filename: string): Promise<"saved" | "shared"> {
  const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const SAF = FileSystem.StorageAccessFramework;
  const name = filename.replace(/\.pdf$/i, "");
  const tryWrite = async (dir: string) => {
    const fileUri = await SAF.createFileAsync(dir, name, "application/pdf");
    try {
      await FileSystem.writeAsStringAsync(fileUri, b64, { encoding: FileSystem.EncodingType.Base64 });
    } catch (e) {
      // Don't leave an empty PDF behind.
      await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => {});
      throw e;
    }
  };
  const saved = await AsyncStorage.getItem(SAVE_DIR_KEY);
  if (saved) {
    try {
      await tryWrite(saved);
      return "saved";
    } catch {
      await AsyncStorage.removeItem(SAVE_DIR_KEY); // permission revoked / folder gone
    }
  }
  // Open the picker inside Download (Android 11+ needs a sub-folder there,
  // e.g. Download/LoadMaster — the picker offers "Create folder").
  let perm: Awaited<ReturnType<typeof SAF.requestDirectoryPermissionsAsync>>;
  try {
    perm = await SAF.requestDirectoryPermissionsAsync(SAF.getUriForDirectoryInRoot("Download"));
  } catch {
    // Some OEM pickers reject the initial-folder hint — open the plain picker.
    perm = await SAF.requestDirectoryPermissionsAsync();
  }
  if (perm.granted) {
    await AsyncStorage.setItem(SAVE_DIR_KEY, perm.directoryUri);
    await tryWrite(perm.directoryUri);
    return "saved";
  }
  // Folder picker cancelled → still let them keep the file via share sheet.
  if (!(await Sharing.isAvailableAsync())) throw new Error("Saving is not available on this phone");
  await withAppLockSuppressed(() => Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: filename, UTI: "com.adobe.pdf" }));
  return "shared";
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
  const uri = await writeNamedPdf(html, filename);
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await withAppLockSuppressed(() => Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: filename,
      UTI: "com.adobe.pdf",
    }));
  }
}

// ---------------- Salary Slip (per driver, per month) ----------------

export type SalarySlipInput = {
  driver: Driver;
  monthKey: string; // "YYYY-MM"
  attendance: Attendance[]; // filtered to driver
  paidThisMonth: number;
  /** Driver advance given this month — deducted like the Salary sheet. */
  advanceThisMonth?: number;
  brandName?: string;
};

function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function computeSalary(input: SalarySlipInput) {
  const type: "salaried" | "rent" =
    (input.driver.driverType as "salaried" | "rent") || "salaried";
  const monthlySalary = Number(input.driver.monthlySalary || 0);
  const dailyRent = Number(input.driver.dailyRent || 0);
  // Duty rules (mirror driver/[id].tsx exactly):
  //   • Day / Night duty → monthly salary ÷ days in the month (30/31)
  //   • 24 Hours duty    → monthly salary ÷ 15 (double shifts)
  //   • Rent driver      → flat daily rent
  const [yy, mm] = input.monthKey.split("-").map(Number);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const dailyRate =
    type === "salaried"
      ? input.driver.dutyType === "24h"
        ? monthlySalary / 15
        : monthlySalary / daysInMonth
      : dailyRent;
  const monthAtt = input.attendance.filter((a) =>
    a.date.startsWith(input.monthKey),
  );
  // Payable days — half days count as 0.5.
  const halfDays = monthAtt.filter((a) => a.status === "half").length;
  const presentFull = monthAtt.filter((a) => a.status === "present").length;
  const presentDays = presentFull + halfDays * 0.5;
  const absentDays = monthAtt.filter((a) => a.status === "absent").length;
  const earned = Math.round(presentDays * dailyRate);
  // Signed balance — same as the Salary sheet (earned − paid − advance).
  const advance = Number(input.advanceThisMonth || 0);
  const balance = Math.round((earned - input.paidThisMonth - advance) * 100) / 100;
  const divisorLabel = type === "salaried" ? (input.driver.dutyType === "24h" ? "÷15" : `÷${daysInMonth}`) : "";
  return {
    type,
    monthlySalary,
    dailyRent,
    dailyRate,
    presentDays,
    absentDays,
    earned,
    balance,
    advance,
    divisorLabel,
    monthAtt,
  };
}

export function buildSalarySlipHTML(input: SalarySlipInput): string {
  const brand = input.brandName || "LoadMaster";
  const c = computeSalary(input);
  const label = monthLabel(input.monthKey);
  // Attendance table: one row per attendance record (sorted)
  const sorted = [...c.monthAtt].sort((a, b) => (a.date < b.date ? -1 : 1));
  const rows =
    sorted.length === 0
      ? `<tr><td colspan="3" style="text-align:center;color:#94A3B8;padding:16px;">No attendance recorded for this month</td></tr>`
      : sorted
          .map((a) => {
            const pay =
              a.status === "present"
                ? formatCurrency(Math.round(c.dailyRate))
                : a.status === "half"
                  ? formatCurrency(Math.round(c.dailyRate / 2))
                  : "—";
            const tone =
              a.status === "present"
                ? "color:#16A34A;font-weight:700;"
                : a.status === "half"
                  ? "color:#B45309;font-weight:700;"
                  : "color:#DC2626;font-weight:700;";
            const label =
              a.status === "present"
                ? "Present"
                : a.status === "half"
                  ? "Half Day"
                  : "Absent";
            return `<tr>
              <td>${esc(formatDate(a.date + "T00:00:00"))}</td>
              <td style="${tone}">${label}</td>
              <td class="num">${pay}</td>
            </tr>`;
          })
          .join("");

  const rateLine =
    c.type === "salaried"
      ? `Monthly Salary: <b>${formatCurrency(c.monthlySalary)}</b>  Per Present Day: <b>${formatCurrency(Math.round(c.dailyRate))}</b> (${c.divisorLabel})`
      : `Daily Rent: <b>${formatCurrency(c.dailyRent)}</b> per Present Day`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${esc(input.driver.name)} — Salary Slip ${esc(label)}</title>
<style>
  * { box-sizing: border-box; font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; }
  body { margin: 0; color: #0F172A; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .brand-bar { background: #1A365D; color: #fff; text-align: center; padding: 12px; font-weight: 800; letter-spacing: 0.5px; font-size: 16px; }
  .container { padding: 20px 24px; }
  h1 { text-align: center; font-size: 22px; margin: 0 0 4px; }
  .sub { text-align: center; color: #475569; font-size: 12px; }
  .month { text-align: center; color: #1A365D; font-weight: 800; margin-top: 6px; margin-bottom: 14px; font-size: 15px; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: 0.5px; margin-left: 6px; }
  .badge.salaried { background: #DBEAFE; color: #1E40AF; }
  .badge.rent { background: #FEF3C7; color: #92400E; }
  .rate { text-align: center; color: #64748B; font-size: 11.5px; margin-bottom: 14px; }
  .summary { display: table; width: 100%; border: 1px solid #E2E8F0; border-radius: 8px; margin-bottom: 16px; }
  .summary .cell { display: table-cell; padding: 12px 8px; text-align: center; border-right: 1px solid #F1F5F9; vertical-align: middle; }
  .summary .cell:last-child { border-right: 0; }
  .summary .label { font-size: 10px; color: #64748B; letter-spacing: 0.6px; text-transform: uppercase; font-weight: 700; }
  .summary .val { font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace; font-size: 14px; font-weight: 800; margin-top: 4px; }
  .val.earn { color: #1A365D; }
  .val.paid { color: #16A34A; }
  .val.bal-pos { color: #DC2626; }
  .val.bal-zero { color: #16A34A; }
  .val.presence { color: #16A34A; }
  .val.absent { color: #DC2626; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden; font-size: 12px; }
  th { background: #F1F5F9; color: #334155; text-align: left; padding: 8px; font-size: 10.5px; letter-spacing: 0.4px; text-transform: uppercase; border-bottom: 1px solid #E2E8F0; }
  td { padding: 8px; border-bottom: 1px solid #F1F5F9; }
  td.num { font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace; text-align: right; white-space: nowrap; font-weight: 700; }
  .footer { margin-top: 24px; text-align: center; color: #94A3B8; font-size: 11px; }
  .save-btn { position: fixed; top: 14px; right: 14px; background: #1A365D; color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; font-weight: 800; font-size: 13px; cursor: pointer; box-shadow: 0 4px 12px rgba(0,0,0,0.15); }
  @media print { .save-btn { display: none; } }
</style>
</head>
<body>
  <button class="save-btn" onclick="window.print()">💾 Save as PDF</button>
  <div class="brand-bar">🏗 ${esc(brand)}</div>
  <div class="container">
    <h1>Salary Slip</h1>
    <div class="sub">
      <b>${esc(input.driver.name)}</b>
      <span class="badge ${c.type}">${c.type === "salaried" ? "SALARIED" : "RENT DRIVER"}</span>
    </div>
    ${input.driver.phone ? `<div class="sub">📞 ${esc(input.driver.phone)}</div>` : ""}
    <div class="month">${esc(label)}</div>
    <div class="rate">${rateLine}</div>

    <div class="summary">
      <div class="cell">
        <div class="label">Payable Days</div>
        <div class="val presence">${Number.isInteger(c.presentDays) ? c.presentDays : c.presentDays.toFixed(1)}</div>
      </div>
      <div class="cell">
        <div class="label">Absent</div>
        <div class="val absent">${c.absentDays}</div>
      </div>
      <div class="cell">
        <div class="label">Earned</div>
        <div class="val earn">${esc(formatCurrency(c.earned))}</div>
      </div>
      <div class="cell">
        <div class="label">Paid</div>
        <div class="val paid">${esc(formatCurrency(input.paidThisMonth))}</div>
      </div>
      ${c.advance > 0 ? `<div class="cell">
        <div class="label">Advance</div>
        <div class="val paid">${esc(formatCurrency(c.advance))}</div>
      </div>` : ""}
      <div class="cell">
        <div class="label">Balance</div>
        <div class="val ${c.balance > 0 ? "bal-pos" : "bal-zero"}">${c.balance < 0 ? "−" : ""}${esc(formatCurrency(Math.abs(c.balance)))}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Status</th>
          <th style="text-align:right">Day Pay</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="footer">PDF generated by LoadMaster  ${esc(formatDate(new Date().toISOString()))}</div>
  </div>
</body>
</html>`;
}

export function buildSalarySlipSummary(input: SalarySlipInput): string {
  const brand = input.brandName || "LoadMaster";
  const c = computeSalary(input);
  const label = monthLabel(input.monthKey);
  const line = "-------------------";
  const money = (n: number) =>
    `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return [
    `*${brand} — Salary Slip*`,
    `Driver: ${input.driver.name}`,
    `Type: ${c.type === "salaried" ? "Salaried" : "Rent Driver"}`,
    `Month: ${label}`,
    line,
    c.type === "salaried"
      ? `Monthly Salary: ${money(c.monthlySalary)}`
      : `Daily Rent: ${money(c.dailyRent)}`,
    `Per Present Day: ${money(Math.round(c.dailyRate))}`,
    line,
    `Payable: ${Number.isInteger(c.presentDays) ? c.presentDays : c.presentDays.toFixed(1)} day${c.presentDays === 1 ? "" : "s"}`,
    `Absent: ${c.absentDays} day${c.absentDays === 1 ? "" : "s"}`,
    `Earned: ${money(c.earned)}`,
    `Paid: ${money(input.paidThisMonth)}`,
    ...(c.advance > 0 ? [`Advance: ${money(c.advance)}`] : []),
    `*Balance: ${c.balance < 0 ? "−" : ""}${money(Math.abs(c.balance))}*`,
    "",
    `— Sent from ${brand} Ledger`,
  ].join("\n");
}

// ---------------- Monthly Business Report ----------------

const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "19 Nov" — fixed 3-letter months (en-IN gives "Sept"). */
function dayMon(d: string | Date): string {
  const x = d instanceof Date ? d : new Date(d);
  return isNaN(x.getTime()) ? esc(String(d)) : `${String(x.getDate()).padStart(2, "0")} ${MON3[x.getMonth()]}`;
}
/** "01 Nov 2026 – 30 Nov 2026" for an inclusive date span. */
export function reportPeriod(start: Date, endInclusive: Date): string {
  return `${dayMon(start)} ${start.getFullYear()} – ${dayMon(endInclusive)} ${endInclusive.getFullYear()}`;
}

type ReportBiz = { name: string; address?: string; phone?: string; gstin?: string };

/** Shared accounting-report styles (P&L monthly + filtered P&L). */
const REPORT_CSS = `  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; font-family: -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
  body { margin: 0; color: #0F172A; background: #fff; font-size: 11px; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { max-width: 760px; margin: 0 auto; padding: 16px; }
  .toolbar { text-align: right; margin-bottom: 10px; }
  .save-btn { background: #1A365D; color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; font-weight: 700; font-size: 12px; cursor: pointer; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 10px; border-bottom: 1.5px solid #0F172A; }
  .biz-name { font-size: 16px; font-weight: 800; }
  .biz-meta { color: #475569; font-size: 10px; margin-top: 2px; }
  .doc { text-align: right; }
  .doc-title { font-size: 14px; font-weight: 800; letter-spacing: 0.3px; }
  .doc-meta { color: #475569; font-size: 10px; margin-top: 2px; }
  .num, .tnum { font-variant-numeric: tabular-nums; }
  .stmt { width: 100%; border-collapse: collapse; margin-top: 12px; }
  .stmt td { padding: 5px 0; border-bottom: 1px solid #F1F5F9; font-size: 11.5px; }
  .stmt td.num { text-align: right; white-space: nowrap; }
  .stmt tr.sub td { font-weight: 700; border-bottom: 1px solid #CBD5E1; }
  .stmt tr.net td { font-weight: 800; font-size: 13px; border-bottom: 3px double #0F172A; padding-top: 7px; }
  .stmt .ind { padding-left: 12px; color: #334155; }
  .loss { color: #B91C1C; }
  .kpis { display: flex; margin-top: 10px; border: 1px solid #E2E8F0; border-radius: 6px; }
  .kpi { flex: 1; padding: 6px 10px; border-right: 1px solid #E2E8F0; }
  .kpi:last-child { border-right: 0; }
  .kpi .k { color: #64748B; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; font-weight: 700; }
  .kpi .v { font-size: 12px; font-weight: 700; margin-top: 1px; }
  h2 { font-size: 11.5px; margin: 14px 0 4px; text-transform: uppercase; letter-spacing: 0.5px; color: #1A365D; }
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.grid thead { display: table-header-group; }
  table.grid tr { page-break-inside: avoid; break-inside: avoid; }
  table.grid th { background: #F1F5F9; color: #334155; text-align: left; padding: 5px 6px; font-size: 9px; letter-spacing: 0.4px; text-transform: uppercase; border-bottom: 1px solid #CBD5E1; }
  table.grid td { padding: 5px 6px; border-bottom: 1px solid #EEF2F6; vertical-align: top; word-wrap: break-word; }
  table.grid th.r, table.grid td.num { text-align: right; white-space: nowrap; }
  table.grid td.dt { white-space: nowrap; color: #334155; }
  table.grid .sub { color: #64748B; font-size: 10px; }
  table.grid .clamp { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  table.grid tr.total td { font-weight: 800; border-top: 1px solid #0F172A; border-bottom: 0; background: #F8FAFC; }
  table.grid td.empty { text-align: center; color: #94A3B8; padding: 10px; }
  .footer { margin-top: 16px; padding-top: 6px; border-top: 1px solid #E2E8F0; display: flex; justify-content: space-between; color: #94A3B8; font-size: 9px; }
  .scroll { width: 100%; }
  @media (max-width: 480px) { .scroll { overflow-x: auto; } .scroll table.grid { min-width: 600px; } .page { padding: 12px; } table.grid { font-size: 9.5px; } table.grid th, table.grid td { padding: 4px 3px; } table.grid th { font-size: 8px; } table.grid .sub { font-size: 9px; } }
  @media print { .toolbar { display: none; } .page { padding: 0; max-width: none; } }
`;

/** Toolbar + business header (left) and document title/meta (right). */
function reportHeader(biz: ReportBiz, title: string, meta: string[]): string {
  const lines = [biz.address, biz.phone ? `Ph: ${biz.phone}` : "", biz.gstin ? `GSTIN: ${biz.gstin}` : ""]
    .filter(Boolean)
    .map((l) => `<div>${esc(l).replace(/\n/g, ", ")}</div>`)
    .join("");
  return `<div class="toolbar"><button class="save-btn" onclick="window.print()">Save as PDF</button></div>
  <div class="head">
    <div>
      <div class="biz-name">${esc(biz.name)}</div>
      <div class="biz-meta">${lines}</div>
    </div>
    <div class="doc">
      <div class="doc-title">${title}</div>
      ${meta.filter(Boolean).map((m) => `<div class="doc-meta">${esc(m)}</div>`).join("")}
    </div>
  </div>`;
}

export type BusinessReportInput = {
  monthKey: string; // "YYYY-MM"
  trips: Trip[]; // published trips only, in that month (+ direct invoices as "inv:" rows)
  payments: Payment[];
  expenses: Expense[];
  customers: Customer[];
  materials: Material[];
  vehicles: Vehicle[];
  drivers: Driver[];
  business?: ReportBiz;
  /** Credit-note taxable value issued in the month (reduces revenue). */
  creditNotes?: number;
};

export function buildBusinessReportHTML(input: BusinessReportInput): string {
  const biz = input.business || { name: "" };
  const label = monthLabel(input.monthKey);
  const inMonth = (d?: string) => (d || "").startsWith(input.monthKey);
  const byDate = <T extends { date: string }>(a: T, b: T) => (a.date < b.date ? -1 : 1);
  const all = input.trips.filter((t) => inMonth(t.date));
  const trips = all.filter((t) => !String(t.id).startsWith("inv:")).sort(byDate);
  const invoices = all.filter((t) => String(t.id).startsWith("inv:")).sort(byDate);
  const payments = input.payments.filter((p) => inMonth(p.date)).sort(byDate);
  // Trip Advance given/returned is wallet money, not a business expense.
  const expenses = input.expenses
    .filter((e) => inMonth(e.date) && !isWalletOnlyExpense(e as { category?: string }))
    .sort(byDate);

  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const creditNotes = Number(input.creditNotes) || 0;
  const revenue = sum(all, (t) => t.amount) - creditNotes;
  const cogs = sum(trips, (t) =>
    t.purchaseQuantity != null && t.purchaseRate != null
      ? Number(t.purchaseQuantity) * Number(t.purchaseRate)
      : t.costPerUnit != null && t.quantity != null
        ? Number(t.costPerUnit) * Number(t.quantity)
        : 0,
  );
  const totalExp = sum(expenses, (e) => e.amount);
  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - totalExp;
  const collected = sum(payments, (p) => p.amount);
  const margin = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;

  const [yy, mm] = input.monthKey.split("-").map(Number);
  const period = reportPeriod(new Date(yy, mm - 1, 1), new Date(yy, mm, 0));

  const custName = (t: { customerId?: string; customerName?: string }) =>
    (t.customerId && input.customers.find((c) => c.id === t.customerId)?.name) || t.customerName || "—";
  const matName = (t: Trip) =>
    (t.materialId && input.materials.find((m) => m.id === t.materialId)?.name) || t.materialName || "—";
  const vehNum = (id?: string | null) => (id && input.vehicles.find((v) => v.id === id)?.number) || "";
  const drvName = (id?: string | null) => (id && input.drivers.find((d) => d.id === id)?.name) || "";
  const shortDate = dayMon;
  const money = (n: number) => esc(formatCurrency(n));
  const qtyFmt = (n: number) => String(Math.round((Number(n) || 0) * 100) / 100);
  const empty = (cols: number, msg: string) => `<tr><td colspan="${cols}" class="empty">${msg}</td></tr>`;

  const tripRows = trips.length
    ? trips
        .map((t) => {
          const v = vehNum(t.vehicleId);
          const d = drvName(t.driverId);
          return `<tr>
          <td class="dt">${shortDate(t.date)}</td>
          <td><div class="clamp">${esc(custName(t))}</div></td>
          <td>${esc(matName(t))}</td>
          <td>${v ? `<div>${esc(v)}</div>` : ""}${d ? `<div class="sub">${esc(d)}</div>` : ""}${!v && !d ? "—" : ""}</td>
          <td class="num">${qtyFmt(t.quantity)}</td>
          <td class="num">${money(t.amount)}</td>
        </tr>`;
        })
        .join("")
    : empty(6, "No trips this month");

  const invRows = invoices
    .map(
      (t) => `<tr>
        <td class="dt">${shortDate(t.date)}</td>
        <td>${esc(formatDcNo((t as any).dcNo))}</td>
        <td><div class="clamp">${esc(custName(t))}</div></td>
        <td class="num">${money(t.amount)}</td>
      </tr>`,
    )
    .join("");

  const payRows = payments.length
    ? payments
        .map(
          (p) => `<tr>
          <td class="dt">${shortDate(p.date)}</td>
          <td><div class="clamp">${esc(custName(p as any))}</div></td>
          <td>${esc(p.method || "Cash")}</td>
          <td class="num">${money(p.amount)}</td>
        </tr>`,
        )
        .join("")
    : empty(4, "No payments this month");

  const expRows = expenses.length
    ? expenses
        .map(
          (e) => `<tr>
          <td class="dt">${shortDate(e.date)}</td>
          <td>${esc(e.category || "Other")}</td>
          <td><div class="clamp">${esc(e.note || "")}</div></td>
          <td class="num">${money(e.amount)}</td>
        </tr>`,
        )
        .join("")
    : empty(4, "No expenses this month");

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Profit &amp; Loss — ${esc(label)}</title>
<style>
${REPORT_CSS}</style>
</head>
<body>
<div class="page">
${reportHeader(biz, "Profit &amp; Loss Statement", [label, period])}

  <table class="stmt">
    ${creditNotes ? `<tr><td>Sales</td><td class="num">${money(revenue + creditNotes)}</td></tr>
    <tr><td class="ind">Less: Credit Notes</td><td class="num">(${money(creditNotes)})</td></tr>` : ""}
    <tr><td>${creditNotes ? "Net Revenue" : "Revenue"}</td><td class="num">${money(revenue)}</td></tr>
    <tr><td class="ind">Less: Cost of Goods</td><td class="num">(${money(cogs)})</td></tr>
    <tr class="sub"><td>Gross Profit</td><td class="num${grossProfit < 0 ? " loss" : ""}">${money(grossProfit)}</td></tr>
    <tr><td class="ind">Less: Expenses</td><td class="num">(${money(totalExp)})</td></tr>
    <tr class="net"><td>${netProfit >= 0 ? "Net Profit" : "Net Loss"}</td><td class="num${netProfit < 0 ? " loss" : ""}">${money(Math.abs(netProfit))}</td></tr>
  </table>

  <div class="kpis">
    <div class="kpi"><div class="k">Trips</div><div class="v tnum">${trips.length}${invoices.length ? ` + ${invoices.length} inv` : ""}</div></div>
    <div class="kpi"><div class="k">Payments Collected</div><div class="v tnum">${money(collected)}</div></div>
    <div class="kpi"><div class="k">Net Margin</div><div class="v tnum${netProfit < 0 ? " loss" : ""}">${margin}%</div></div>
  </div>

  <h2>Trips (${trips.length})</h2>
  <table class="grid">
    <colgroup><col style="width:11%"/><col style="width:24%"/><col style="width:19%"/><col style="width:20%"/><col style="width:9%"/><col style="width:17%"/></colgroup>
    <thead><tr><th>Date</th><th>Customer</th><th>Material</th><th>Vehicle / Driver</th><th class="r">Qty</th><th class="r">Amount</th></tr></thead>
    <tbody>${tripRows}${trips.length ? `<tr class="total"><td colspan="4">Total</td><td class="num">${qtyFmt(sum(trips, (t) => t.quantity))}</td><td class="num">${money(sum(trips, (t) => t.amount))}</td></tr>` : ""}</tbody>
  </table>

  ${
    invoices.length
      ? `<h2>Direct Invoices (${invoices.length})</h2>
  <table class="grid">
    <colgroup><col style="width:11%"/><col style="width:20%"/><col style="width:52%"/><col style="width:17%"/></colgroup>
    <thead><tr><th>Date</th><th>Invoice No</th><th>Customer</th><th class="r">Amount</th></tr></thead>
    <tbody>${invRows}<tr class="total"><td colspan="3">Total</td><td class="num">${money(sum(invoices, (t) => t.amount))}</td></tr></tbody>
  </table>`
      : ""
  }

  <h2>Payments Received (${payments.length})</h2>
  <table class="grid">
    <colgroup><col style="width:11%"/><col style="width:52%"/><col style="width:20%"/><col style="width:17%"/></colgroup>
    <thead><tr><th>Date</th><th>Customer</th><th>Method</th><th class="r">Amount</th></tr></thead>
    <tbody>${payRows}${payments.length ? `<tr class="total"><td colspan="3">Total</td><td class="num">${money(collected)}</td></tr>` : ""}</tbody>
  </table>

  <h2>Expenses (${expenses.length})</h2>
  <table class="grid">
    <colgroup><col style="width:11%"/><col style="width:22%"/><col style="width:50%"/><col style="width:17%"/></colgroup>
    <thead><tr><th>Date</th><th>Category</th><th>Note</th><th class="r">Amount</th></tr></thead>
    <tbody>${expRows}${expenses.length ? `<tr class="total"><td colspan="3">Total</td><td class="num">${money(totalExp)}</td></tr>` : ""}</tbody>
  </table>

  <div class="footer"><span>${esc(biz.name)}</span><span>Generated on ${esc(formatDate(new Date().toISOString()))}</span></div>
</div>
</body>
</html>`;
}

export function buildBusinessReportSummary(input: BusinessReportInput): string {
  const brand = input.business?.name || "";
  const label = monthLabel(input.monthKey);
  const trips = input.trips.filter((t) => (t.date || "").startsWith(input.monthKey));
  const payments = input.payments.filter((p) =>
    (p.date || "").startsWith(input.monthKey),
  );
  const expenses = input.expenses.filter((e) =>
    (e.date || "").startsWith(input.monthKey),
  );
  const revenue = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const cogs = trips.reduce((s, t) => {
    if (t.purchaseQuantity != null && t.purchaseRate != null) {
      return s + Number(t.purchaseQuantity) * Number(t.purchaseRate);
    }
    if (t.costPerUnit != null && t.quantity != null) {
      return s + Number(t.costPerUnit) * Number(t.quantity);
    }
    return s;
  }, 0);
  const totalExp = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - totalExp;
  const totalCollected = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const money = (n: number) =>
    `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const line = "-------------------";
  return [
    `*${brand} — Monthly Report*`,
    `Month: ${label}`,
    line,
    `Revenue: ${money(revenue)}`,
    `Cost of Goods: ${money(cogs)}`,
    `Expenses: ${money(totalExp)}`,
    line,
    `Gross Profit: ${money(grossProfit)}`,
    `*Net ${netProfit >= 0 ? "Profit" : "Loss"}: ${money(Math.abs(netProfit))}*`,
    line,
    `Trips: ${trips.length}`,
    `Payments Collected: ${money(totalCollected)}`,
    "",
    `— Sent from ${brand} Ledger`,
  ].join("\n");
}


// ---------------- Filtered P&L Report ----------------
//
// Generates a PDF that mirrors the P&L page filters — one document
// scoped to a specific Customer / Material / Vehicle / Driver (any
// combination) plus a date range. Every trip that matches is listed
// with its revenue, purchase cost and per-trip profit so the operator
// can hand over an itemised statement.

export type FilteredPnLInput = {
  rangeLabel: string; // "Today" / "Yesterday" / "Month till date" / "Previous month" / "All" / custom
  filters: {
    customer?: string;
    material?: string;
    vehicle?: string;
    driver?: string;
  };
  trips: Trip[]; // already scope-filtered
  customers: Customer[];
  materials: Material[];
  vehicles: Vehicle[];
  drivers: Driver[];
  business?: ReportBiz;
  /** "01 Nov 2026 – 20 Nov 2026"; omitted for All time. */
  period?: string;
  /** Credit-note taxable value in scope (reduces revenue). */
  creditNotes?: number;
  /** Expenses attributable to the filter (driver bhatta on driver-only filter). */
  expenses?: { date: string; category: string; note: string; amount: number }[];
};

export function buildFilteredPnLHTML(input: FilteredPnLInput): string {
  const biz = input.business || { name: "" };
  const trips = [...input.trips].sort((a, b) => (a.date < b.date ? -1 : 1));
  const money = (n: number) => esc(formatCurrency(n));
  const qtyFmt = (n: number) => String(Math.round((Number(n) || 0) * 100) / 100);
  const shortDate = dayMon;
  const custName = (t: Trip) =>
    (t.customerId && input.customers.find((c) => c.id === t.customerId)?.name) || t.customerName || "—";
  const matName = (t: Trip) =>
    (t.materialId && input.materials.find((m) => m.id === t.materialId)?.name) || t.materialName || "—";
  const vehNum = (id?: string | null) => (id && input.vehicles.find((v) => v.id === id)?.number) || "";
  const drvName = (id?: string | null) => (id && input.drivers.find((d) => d.id === id)?.name) || "";
  const tripCost = (t: Trip) =>
    t.purchaseQuantity != null && t.purchaseRate != null
      ? Number(t.purchaseQuantity) * Number(t.purchaseRate)
      : t.costPerUnit != null && t.quantity != null
        ? Number(t.costPerUnit) * Number(t.quantity)
        : 0;

  const creditNotes = Number(input.creditNotes) || 0;
  const sales = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const revenue = sales - creditNotes;
  const cogs = trips.reduce((s, t) => s + tripCost(t), 0);
  const gross = revenue - cogs;
  const expenses = [...(input.expenses || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  const totalExp = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const profit = gross - totalExp;
  const qtyTotal = trips.reduce((s, t) => s + (Number(t.quantity) || 0), 0);
  const margin = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;

  const f = input.filters;
  const filterBits = [
    f.customer && `Customer: ${f.customer}`,
    f.material && `Material: ${f.material}`,
    f.vehicle && `Vehicle: ${f.vehicle}`,
    f.driver && `Driver: ${f.driver}`,
  ].filter(Boolean) as string[];

  const rows = trips.length
    ? trips
        .map((t) => {
          const cost = tripCost(t);
          const p = (Number(t.amount) || 0) - cost;
          const v = vehNum(t.vehicleId);
          const d = drvName(t.driverId);
          return `<tr>
          <td class="dt">${shortDate(t.date)}${t.dcNo ? `<div class="sub">${esc(formatDcNo(t.dcNo))}</div>` : ""}</td>
          <td><div class="clamp">${esc(custName(t))}</div><div class="sub">${esc(matName(t))}</div></td>
          <td>${v ? `<div>${esc(v)}</div>` : ""}${d ? `<div class="sub">${esc(d)}</div>` : ""}${!v && !d ? "—" : ""}</td>
          <td class="num">${qtyFmt(t.quantity)}</td>
          <td class="num">${money(Number(t.amount) || 0)}</td>
          <td class="num">${money(cost)}</td>
          <td class="num${p < 0 ? " loss" : ""}">${money(p)}</td>
        </tr>`;
        })
        .join("")
    : `<tr><td colspan="7" class="empty">No matching trips for this filter</td></tr>`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Profit &amp; Loss — ${esc(input.rangeLabel)}</title>
<style>
${REPORT_CSS}</style>
</head>
<body>
<div class="page">
  ${reportHeader(biz, "Profit &amp; Loss Statement", [input.rangeLabel, input.period || "", filterBits.length ? filterBits.join(" • ") : "All trips"])}

  <table class="stmt">
    ${creditNotes ? `<tr><td>Sales</td><td class="num">${money(sales)}</td></tr>
    <tr><td class="ind">Less: Credit Notes</td><td class="num">(${money(creditNotes)})</td></tr>` : ""}
    <tr><td>${creditNotes ? "Net Revenue" : "Revenue"}</td><td class="num">${money(revenue)}</td></tr>
    <tr><td class="ind">Less: Cost of Goods</td><td class="num">(${money(cogs)})</td></tr>
    ${expenses.length ? `<tr class="sub"><td>Gross Profit</td><td class="num${gross < 0 ? " loss" : ""}">${money(gross)}</td></tr>
    <tr><td class="ind">Less: Expenses</td><td class="num">(${money(totalExp)})</td></tr>` : ""}
    <tr class="net"><td>${expenses.length ? (profit >= 0 ? "Net Profit" : "Net Loss") : profit >= 0 ? "Gross Profit" : "Gross Loss"}</td><td class="num${profit < 0 ? " loss" : ""}">${money(Math.abs(profit))}</td></tr>
  </table>

  <div class="kpis">
    <div class="kpi"><div class="k">Trips</div><div class="v tnum">${trips.length}</div></div>
    <div class="kpi"><div class="k">Total Qty</div><div class="v tnum">${qtyFmt(qtyTotal)}</div></div>
    <div class="kpi"><div class="k">Margin</div><div class="v tnum${profit < 0 ? " loss" : ""}">${margin}%</div></div>
  </div>

  <h2>Trips (${trips.length})</h2>
  <div class="scroll"><table class="grid">
    <colgroup><col style="width:11%"/><col style="width:25%"/><col style="width:17%"/><col style="width:8%"/><col style="width:13%"/><col style="width:13%"/><col style="width:13%"/></colgroup>
    <thead><tr><th>Date / DC</th><th>Customer / Material</th><th>Vehicle / Driver</th><th class="r">Qty</th><th class="r">Revenue</th><th class="r">Cost</th><th class="r">Profit</th></tr></thead>
    <tbody>${rows}${trips.length ? `<tr class="total"><td colspan="3">Total</td><td class="num">${qtyFmt(qtyTotal)}</td><td class="num">${money(sales)}</td><td class="num">${money(cogs)}</td><td class="num${sales - cogs < 0 ? " loss" : ""}">${money(sales - cogs)}</td></tr>` : ""}</tbody>
  </table></div>
${expenses.length ? `
  <h2>Expenses (${expenses.length})</h2>
  <table class="grid">
    <colgroup><col style="width:11%"/><col style="width:22%"/><col style="width:50%"/><col style="width:17%"/></colgroup>
    <thead><tr><th>Date</th><th>Category</th><th>Note</th><th class="r">Amount</th></tr></thead>
    <tbody>${expenses.map((e) => `<tr><td class="dt">${dayMon(e.date)}</td><td>${esc(e.category)}</td><td><div class="clamp">${esc(e.note)}</div></td><td class="num">${money(e.amount)}</td></tr>`).join("")}<tr class="total"><td colspan="3">Total</td><td class="num">${money(totalExp)}</td></tr></tbody>
  </table>` : ""}

  <div class="footer"><span>${esc(biz.name)}</span><span>Generated on ${esc(formatDate(new Date().toISOString()))}</span></div>
</div>
</body>
</html>`;
}

// ---------------- GST Quote ----------------

export type QuoteItem = {
  /** "<tripId>-item" for lines converted from a trip. */
  id?: string;
  name: string;
  description?: string;
  hsn: string;
  qty: number;
  rate: number;
  cgstPct: number;
  sgstPct: number;
  igstPct?: number;
};

export type QuoteInput = {
  documentType?: "quote" | "invoice"; // defaults to "quote"
  /** Invoice from a non-GST business → "BILL OF SUPPLY", no tax lines. */
  billOfSupply?: boolean;
  /** Quote for a non-GST customer → no tax lines (title stays QUOTATION). */
  noTax?: boolean;
  quoteNumber: string; // e.g. "QT-000006" or "INV-000006"
  quoteDate: string; // "YYYY-MM-DD"
  /** Invoice: customer PO number + payment due date ("YYYY-MM-DD"). */
  poNumber?: string;
  dueDate?: string;
  /** Quote Expiry Date "YYYY-MM-DD" (quotes only). */
  expiryDate?: string;
  /** Already settled against this invoice (from the ledger) → Balance Due = total − paid. */
  amountPaid?: number;
  /** Credit notes applied to this invoice (summed into one "Credit Balance" line). */
  credits?: { number: string; amount: number }[];
  /** Customer's advance / credit balance after this invoice (shown when > 0). */
  creditBalance?: number;
  /** VOID invoice → big diagonal "VOID" watermark on the document. */
  voided?: boolean;
  /** Credit Note mode: same layout, titled CREDIT NOTE, against an invoice. */
  creditNote?: {
    againstNumber: string;
    againstDate?: string;
    reason: string;
    cancelled?: boolean;
  };
  business: {
    name: string;
    address: string;
    gstin: string;
    phone: string;
    email: string;
    logo?: string;
    bankName?: string;
    bankAccountHolder?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankBranch?: string;
    /** Signature / stamp image (data URI) above "Authorized Signature". */
    signature?: string;
  };
  billTo: {
    name: string;
    gstin?: string;
    address?: string;
    /** Printed as "Ship To" only when it differs from the billing address. */
    shipTo?: string;
  };
  placeOfSupply?: string;
  items: QuoteItem[];
  notes?: string;
};

function numberToWordsIndian(num: number): string {
  const rupees = Math.floor(num);
  const paise = Math.round((num - rupees) * 100);
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven",
    "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen",
    "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = [
    "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy",
    "Eighty", "Ninety",
  ];
  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
  };
  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    let s = "";
    if (h) s += ones[h] + " Hundred";
    if (r) s += (s ? " " : "") + twoDigits(r);
    return s;
  };
  const inWords = (n: number): string => {
    if (n === 0) return "Zero";
    let s = "";
    const crore = Math.floor(n / 10000000);
    n = n % 10000000;
    const lakh = Math.floor(n / 100000);
    n = n % 100000;
    const thousand = Math.floor(n / 1000);
    n = n % 1000;
    if (crore) s += twoDigits(crore) + " Crore";
    if (lakh) s += (s ? " " : "") + twoDigits(lakh) + " Lakh";
    if (thousand) s += (s ? " " : "") + twoDigits(thousand) + " Thousand";
    if (n) s += (s ? " " : "") + threeDigits(n);
    return s.trim();
  };
  let result = `Indian Rupee ${inWords(rupees)}`;
  if (paise > 0) {
    result += ` and ${inWords(paise)} Paise`;
  }
  return `${result} Only`;
}

export function buildQuoteHTML(input: QuoteInput): string {
  const { business, billTo, items, notes, quoteNumber, quoteDate } = input;
  const cn = input.creditNote;
  const isInvoice = input.documentType === "invoice" && !cn;
  const isBos = (isInvoice || !!cn) && !!input.billOfSupply;
  const docTitle = cn ? "CREDIT NOTE" : isBos ? "BILL OF SUPPLY" : isInvoice ? "TAX INVOICE" : "QUOTATION";
  // Reference layout uses Western thousand grouping (125,078.47).
  const fmt = (n: number) =>
    n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  let subTotal = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  const rows = items
    .map((it, i) => {
      const amount = +(it.qty * it.rate).toFixed(2);
      const cgst = +((amount * it.cgstPct) / 100).toFixed(2);
      const sgst = +((amount * it.sgstPct) / 100).toFixed(2);
      const igst = +((amount * (it.igstPct || 0)) / 100).toFixed(2);
      subTotal += amount;
      totalCgst += cgst;
      totalSgst += sgst;
      totalIgst += igst;
      return `<tr>
        <td>${i + 1}</td>
        <td>
          <div>${esc(it.name)}</div>
          ${it.description ? `<div style="font-size:9px;color:#555;margin-top:1px">${esc(it.description)}</div>` : ""}
        </td>
        <td>${esc(it.hsn)}</td>
        <td>${it.qty}</td>
        <td>${fmt(it.rate)}</td>
        <td>${fmt(amount)}</td>
      </tr>`;
    })
    .join("");
  const total = +(subTotal + totalCgst + totalSgst + totalIgst).toFixed(2);
  const words = numberToWordsIndian(total);
  const cgstRate = items.length > 0 ? items[0].cgstPct : 2.5;
  const sgstRate = items.length > 0 ? items[0].sgstPct : 2.5;
  const igstRate = items.length > 0 ? items[0].igstPct || 0 : 0;
  // Inter-state supply → a single IGST line instead of CGST + SGST.
  const isIgst = items.some((it) => (it.igstPct || 0) > 0);
  // Mixed GST rates → no single % in the label (item order must not matter).
  const mixedRates = items.some((it) => it.cgstPct !== cgstRate || it.sgstPct !== sgstRate || (it.igstPct || 0) !== igstRate);
  const dateFmt = formatDate(quoteDate + "T00:00:00");
  const notesText =
    (notes || "").trim() || (isInvoice ? "Thanks for your business." : "");
  const hasBank = !!(
    business.bankName ||
    business.bankAccountNumber ||
    business.bankIfsc ||
    business.bankAccountHolder
  );

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=820, initial-scale=1"/>
<title>${esc(docTitle)} ${esc(quoteNumber)}</title>
<style>
  * { box-sizing: border-box; font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; }
  body { margin: 0; color: #333333; background: #fff; font-size: 12.5px; -webkit-text-size-adjust: 100%; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* A4 with fixed 15 / 14 / 15 mm margins on EVERY printed page (so the
     phone / browser can't add its own). On screen the same margins come
     from .container padding; in print that padding is removed. */
  @page { size: A4; margin: 15mm 14mm 15mm; }
  .container { padding: 15mm 14mm 15mm; max-width: 820px; margin: 0 auto; }

  .brand-strip { height: 7px; background: #1A365D; border-bottom: 2px solid #FDB913; border-radius: 2px; margin-bottom: 18px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  /* Height-capped so square / padded logos don't push the address down. */
  .brand-logo { display: block; width: 32mm; height: auto; max-height: 24mm; object-fit: contain; object-position: left center; }
  .brand-fallback { line-height: 1; }
  .brand-fallback .lm { font-weight: 900; font-size: 30px; letter-spacing: 0.4px; }
  .brand-fallback .lm1 { color: #1A365D; }
  .brand-fallback .lm2 { color: #F59E0B; }
  .biz-info { font-size: 12.5px; line-height: 1.55; margin-top: 6px; word-break: break-word; }
  .biz-info > div { margin: 0; }
  .doc-right { text-align: right; flex-shrink: 0; }
  .doc-title { color: #4A90C2; font-size: 26px; font-weight: 400; letter-spacing: 0.5px; margin: 0; }
  .doc-no { font-weight: 800; font-size: 13px; margin-top: 6px; color: #1A1A1A; }
  .bd-head { margin-top: 24px; }
  .bd-head .lbl { font-size: 12px; font-weight: 700; color: #333; }
  .bd-head .val { font-size: 17px; font-weight: 800; color: #1A1A1A; margin-top: 2px; }

  .mid-row { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 36px; gap: 16px; }
  .bill-to-label { color: #555; font-size: 12.5px; }
  .bill-to-name { font-weight: 800; font-size: 13px; margin-top: 2px; color: #1A1A1A; }
  .bill-to-gstin, .bill-to-addr { font-size: 12.5px; color: #333; margin-top: 2px; word-break: break-word; }
  .meta-table { border-collapse: collapse; }
  .meta-table td { padding: 4px 0; font-size: 12.5px; }
  .meta-table .k { text-align: right; color: #333; padding-right: 48px; white-space: nowrap; }
  .meta-table .v { color: #1A1A1A; }
  .place { margin-top: 20px; font-size: 12.5px; color: #333; }

  table.items { width: 100%; border-collapse: collapse; margin-top: 26px; }
  .items th { background: #2F80B9; color: #fff; font-weight: 700; padding: 9px 12px; font-size: 12.5px; text-align: left; }
  .items td { padding: 14px 12px; border-bottom: 1px solid #E5E7EB; vertical-align: top; line-height: 1.45; }

  .totals { margin-top: 26px; display: flex; justify-content: flex-end; }
  .totals table { width: 340px; border-collapse: collapse; }
  .totals td { padding: 8px 12px; font-size: 12.5px; }
  .totals .k { text-align: right; color: #333; }
  .totals .v { text-align: right; color: #1A1A1A; white-space: nowrap; }
  .totals .total-row td { font-weight: 800; color: #1A1A1A; }
  .totals .bal-row td { background: #E9F3FA; font-weight: 800; color: #1A1A1A; padding: 12px; }

  .totals-col { width: 340px; max-width: 100%; }
  .totals-col table { width: 100%; }
  /* Total In Words — aligned to the same left/right edges as the totals box. */
  .words { margin-top: 10px; padding: 8px 12px; font-size: 12.5px; box-sizing: border-box; width: 100%; }
  .totals .words, .totals .words .k, .totals .words .v { text-align: left; }
  .words .k { color: #333; }
  .words .v { display: block; margin-top: 2px; font-style: italic; font-weight: 700; color: #1A1A1A; line-height: 1.45; white-space: normal; overflow-wrap: anywhere; }

  .notes { margin-top: 48px; }
  .notes-label { color: #444; font-size: 12.5px; margin-bottom: 6px; }
  .notes-body { color: #333; font-size: 12.5px; }
  .bank-plain { margin-top: 16px; border-collapse: collapse; }
  .bank-plain td { font-size: 12.5px; color: #333; padding: 1px 0; }
  .bank-plain .k { width: 64px; }

  .terms { margin-top: 48px; }
  .terms-label { font-size: 13px; color: #1A1A1A; margin-bottom: 8px; }
  .terms-body { font-size: 11.5px; color: #333; line-height: 1.6; }

  .sig { margin-top: 90px; }
  .sig-space { height: 56px; display: flex; align-items: flex-end; }
  .sig-img { max-height: 56px; max-width: 180px; object-fit: contain; }
  .sig-label { font-size: 12.5px; color: #1A1A1A; }

  .powered {
    margin-top: 56px;
    padding-top: 10px;
    border-top: 1px solid #E5E7EB;
    display: flex;
    justify-content: space-between;
    color: #666;
    font-size: 11px;
    letter-spacing: 0.6px;
  }
  .save-btn { position: fixed; bottom: 12px; right: 12px; background: #1A365D; color: #fff; border: 0; padding: 8px 13px; border-radius: 999px; font-weight: 800; font-size: 11.5px; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,0.22); z-index: 10; }
  @media (max-width: 640px) {
    .container { padding: 18px 14px; }
    .head { flex-wrap: wrap; }
    .doc-right { text-align: left; width: 100%; margin-top: 12px; }
    .doc-title { font-size: 22px; }
    .mid-row { flex-direction: column; }
    .meta-table .k { text-align: left; padding-right: 16px; }
    .items th, .items td { padding: 8px 6px; font-size: 11px; }
    .totals { justify-content: stretch; }
    .totals table, .totals-col { width: 100%; }
    .sig { margin-top: 48px; }
  }
  @media print {
    .save-btn { display: none; }
    body { font-size: 11.5px; }
    .container { padding: 0; max-width: none; }
  }
</style>
</head>
<body>
  <button class="save-btn" onclick="window.print()">💾 Save as PDF</button>
  ${input.voided || cn?.cancelled ? `<div style="position:fixed;top:40%;left:0;right:0;text-align:center;font-size:${cn?.cancelled ? 90 : 120}px;font-weight:900;color:rgba(220,38,38,0.18);transform:rotate(-30deg);pointer-events:none;z-index:999;letter-spacing:12px">${cn?.cancelled ? "CANCELLED" : "VOID"}</div>` : ""}
  <div class="container">
    <div class="brand-strip"></div>
    ${(() => {
      // Logo centred / right-aligned → brand sits on its own row above the header.
      const bp = pdfBrandParts(!!business.logo);
      const { align } = pdfLogoLayout();
      if (align === "left" || (!bp.showLogo && !bp.showName)) return "";
      return `<div class="brand-top" style="text-align:${align};margin-bottom:10px;">
        ${bp.showLogo ? `<img class="brand-logo" style="${pdfLogoImgStyle()}" src="${esc(business.logo || "")}" />` : ""}
        ${bp.showName ? `<div style="font-weight:800;font-size:18px;color:#0F172A;margin:${bp.showLogo ? "4px" : "0"} 0 0;">${esc(business.name)}</div>` : ""}
      </div>`;
    })()}
    <div class="head">
      <div>
        ${pdfLogoLayout().align === "left" && pdfBrandParts(!!business.logo).showLogo
          ? `<img class="brand-logo" style="${pdfLogoImgStyle()}" src="${esc(business.logo || "")}" />`
          : ""}
        ${pdfLogoLayout().align === "left" && pdfBrandParts(!!business.logo).showName
          ? `<div style="font-weight:800;font-size:18px;color:#0F172A;margin:${pdfBrandParts(!!business.logo).showLogo ? "4px" : "0"} 0 0;">${esc(business.name)}</div>`
          : ""}
        <div class="biz-info">
          ${business.address ? `<div>${esc(business.address).replace(/\n/g, "<br/>")}</div>` : ""}
          ${business.gstin && !isBos ? `<div>GSTIN ${esc(business.gstin)}</div>` : ""}
          ${business.phone ? `<div>${esc(business.phone)}</div>` : ""}
          ${business.email ? `<div>${esc(business.email)}</div>` : ""}
        </div>
      </div>
      <div class="doc-right">
        <h1 class="doc-title">${esc(docTitle)}</h1>
        <div class="doc-no"># ${esc(cn ? quoteNumber : formatInvNo(quoteNumber))}</div>
        ${cn ? `<div class="bd-head"><div class="lbl">Credit Amount</div><div class="val">₹${fmt(total)}</div></div>` : ""}
        ${isInvoice && !input.voided ? `<div class="bd-head"><div class="lbl">Balance Due</div><div class="val">₹${fmt(Math.max(0, +(total - (input.amountPaid || 0)).toFixed(2)))}</div></div>` : ""}
      </div>
    </div>

    <div class="mid-row">
      <div>
        <div class="bill-to-label">Bill To</div>
        <div class="bill-to-name">${esc(billTo.name.toUpperCase())}</div>
        ${billTo.gstin ? `<div class="bill-to-gstin">GSTIN ${esc(billTo.gstin)}</div>` : ""}
        ${billTo.address ? `<div class="bill-to-addr">${esc(billTo.address)}</div>` : ""}
        ${billTo.shipTo && billTo.shipTo !== billTo.address ? `<div class="bill-to-label" style="margin-top:10px">Ship To</div><div class="bill-to-addr">${esc(billTo.shipTo)}</div>` : ""}
      </div>
      <table class="meta-table">
        <tr><td class="k">${cn ? "Credit Note" : isInvoice ? "Invoice" : "Quote"} Date :</td><td class="v">${esc(dateFmt)}</td></tr>
        ${cn ? `<tr><td class="k">Against Invoice :</td><td class="v">${esc(formatInvNo(cn.againstNumber))}</td></tr>
        ${cn.againstDate ? `<tr><td class="k">Invoice Date :</td><td class="v">${esc(formatDate(cn.againstDate + "T00:00:00"))}</td></tr>` : ""}
        <tr><td class="k">Reason :</td><td class="v">${esc(cn.reason)}</td></tr>` : ""}
        ${isInvoice && input.poNumber ? `<tr><td class="k">PO Number :</td><td class="v">${esc(input.poNumber)}</td></tr>` : ""}
        ${isInvoice ? (() => {
          const due = input.dueDate && input.dueDate > quoteDate ? input.dueDate : quoteDate;
          const days = Math.round((new Date(`${due}T00:00:00`).getTime() - new Date(`${quoteDate}T00:00:00`).getTime()) / 86400000);
          return `<tr><td class="k">Terms :</td><td class="v">${days > 0 ? `Net ${days}` : "Due on Receipt"}</td></tr>
        <tr><td class="k">Due Date :</td><td class="v">${esc(formatDate(due + "T00:00:00"))}</td></tr>`;
        })() : ""}
        ${!isInvoice && !cn && input.expiryDate ? `<tr><td class="k">Expiry Date :</td><td class="v">${esc(formatDate(input.expiryDate + "T00:00:00"))}</td></tr>` : ""}
      </table>
    </div>

    ${input.placeOfSupply ? `<div class="place">Place Of Supply: ${esc(input.placeOfSupply)}</div>` : ""}

    <table class="items">
      <thead>
        <tr>
          <th style="width:44px;">S.No</th>
          <th>Goods &amp; Description</th>
          <th style="width:100px;">HSN/SAC</th>
          <th style="width:76px;">Qty</th>
          <th style="width:96px;">Rate</th>
          <th style="width:110px;">Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="totals"><div class="totals-col">
      <table>
        <tr><td class="k">Sub Total</td><td class="v">${fmt(subTotal)}</td></tr>
        ${isBos || input.noTax ? "" : isIgst ? `<tr><td class="k">${mixedRates ? "IGST" : `IGST${igstRate} (${igstRate}%)`}</td><td class="v">${fmt(totalIgst)}</td></tr>` : `<tr><td class="k">${mixedRates ? "CGST" : `CGST${cgstRate} (${cgstRate}%)`}</td><td class="v">${fmt(totalCgst)}</td></tr>
        <tr><td class="k">${mixedRates ? "SGST" : `SGST${sgstRate} (${sgstRate}%)`}</td><td class="v">${fmt(totalSgst)}</td></tr>`}
        <tr class="total-row"><td class="k">${cn ? "Total Credit" : "Total"}</td><td class="v">₹${fmt(total)}</td></tr>
        ${isInvoice && !input.voided ? (() => {
          // All credit notes as one "Credit Balance" line; payments are not itemised.
          const creditSum = (input.credits || []).filter((c) => c.amount > 0.004).reduce((s, c) => s + c.amount, 0);
          return creditSum > 0.004 ? `<tr><td class="k">Credit Balance</td><td class="v">(−) ${fmt(creditSum)}</td></tr>` : "";
        })() : ""}
        ${isInvoice && !input.voided ? `<tr class="bal-row"><td class="k">Balance Due</td><td class="v">₹${fmt(Math.max(0, +(total - (input.amountPaid || 0)).toFixed(2)))}</td></tr>` : ""}
        ${isInvoice && !input.voided && (input.creditBalance || 0) > 0.004 ? `<tr><td class="k">Customer Credit Balance</td><td class="v">₹${fmt(input.creditBalance || 0)}</td></tr>` : ""}
      </table>
      <div class="words">
        <div class="k">Total In Words:</div>
        <div class="v">${esc(words)}</div>
      </div>
    </div></div>

    ${notesText || (isInvoice && hasBank) ? `<div class="notes">
      ${notesText ? `<div class="notes-label">Notes</div><div class="notes-body">${esc(notesText)}</div>` : ""}
      ${isInvoice && hasBank ? `<table class="bank-plain">
        ${business.bankAccountHolder || business.name ? `<tr><td class="k">Name</td><td>: ${esc(business.bankAccountHolder || business.name)}</td></tr>` : ""}
        ${business.bankAccountNumber ? `<tr><td class="k">A/c No</td><td>: ${esc(business.bankAccountNumber)}</td></tr>` : ""}
        ${business.bankName ? `<tr><td class="k">Bank</td><td>: ${esc(business.bankName)}</td></tr>` : ""}
        ${business.bankIfsc ? `<tr><td class="k">IFSC</td><td>: ${esc(business.bankIfsc)}</td></tr>` : ""}
        ${business.bankBranch ? `<tr><td class="k">Branch</td><td>: ${esc(business.bankBranch)}</td></tr>` : ""}
      </table>` : ""}
    </div>` : ""}

    ${isInvoice ? `<div class="terms">
      <div class="terms-label">Terms &amp; Conditions</div>
      <div class="terms-body">
        Goods once sold will not be taken back.<br/>
        Rate of interest 25% per annum will be charged on unpaid or partially paid invoices.<br/>
        Subject to Hyderabad (Telangana State) Jurisdiction.
      </div>
    </div>` : ""}

    <div class="sig">
      <div class="sig-space">${business.signature ? `<img class="sig-img" src="${esc(business.signature)}" alt="" />` : ""}</div>
      <div class="sig-label">Authorized Signature</div>
    </div>

    <div class="powered"><span>POWERED BY&nbsp;&nbsp;${esc(business.name)}</span><span>1</span></div>
  </div>
</body>
</html>`;
}

export function buildQuoteSummary(input: QuoteInput): string {
  let total = 0;
  input.items.forEach((it) => {
    const amt = it.qty * it.rate;
    total += amt * (1 + (it.cgstPct + it.sgstPct + (it.igstPct || 0)) / 100);
  });
  const money = (n: number) =>
    `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return [
    `*${input.business.name} — Quote*`,
    input.voided ? "*** VOID — this invoice is cancelled ***" : "",
    `Quote #: ${formatInvNo(input.quoteNumber)}`,
    `Date: ${formatDate(input.quoteDate + "T00:00:00")}`,
    "-------------------",
    `Bill To: ${input.billTo.name}`,
    input.billTo.gstin ? `GSTIN: ${input.billTo.gstin}` : "",
    "-------------------",
    ...input.items.map(
      (it, i) =>
        `${i + 1}. ${it.name} — QTY: ${it.qty} × ${money(it.rate)} = ${money(it.qty * it.rate)}`,
    ),
    "-------------------",
    `*Total (incl. GST): ${money(total)}*`,
    "",
    input.notes ? input.notes : "Looking forward for your business.",
    "",
    `— Sent from ${input.business.name}`,
  ]
    .filter(Boolean)
    .join("\n");
}



// ---------------- Customer Aggregate/Material Received Report ----------------

/**
 * One row of the customer report table (mirrors the on-screen columns).
 * Row order and totals are computed by the caller — this builder only
 * lays out the HTML/CSS in a print-friendly way (A4 landscape, black
 * border grid, right-aligned quantities, highlighted totals row).
 */
export type CustomerReportRow = {
  dcNo: string;
  invoiceDate: string; // human-formatted (e.g. "20-08-2026")
  customerName: string;
  itemName: string;
  uom: string;
  invoiceQty: number;
  receivedQty: number;
  rate: number; // ₹/MT sale rate
  total: number; // ₹ line total (qty × rate)
  vehicleNo: string;
};

export type CustomerReportInput = {
  brandName?: string;
  brandLogo?: string;
  projectTitle: string; // e.g. "Yashoda Project Aggregate Details Received - MMS"
  dateRangeLabel: string; // e.g. "DATE : 20.08.2026 to 13.09.2026"
  rows: CustomerReportRow[];
  totals: {
    invoiceQty: number;
    receivedQty: number;
    total: number; // ₹ grand total across rows
  };
  /** Per-material summary at the bottom (10MM, 20MM, Robo Sand, …). */
  materialSummary: Array<{
    label: string;
    loads: number;
    totalQty: number;
  }>;
  grandTotals: {
    loads: number;
    totalQty: number;
  };
  /** Column visibility toggles from the report screen. All default to
   *  true when this field is omitted so older callers keep working. */
  visibleColumns?: {
    dcNo?: boolean;
    invoiceQty?: boolean;
    receivedQty?: boolean;
    rate?: boolean;
    total?: boolean;
    vehicleNo?: boolean;
  };
  /** Optional custom labels/names for the two signature slots at the
   *  bottom of the report. When omitted we fall back to the standard
   *  "Prepared by" / "Received by" plus brand/customer sub-labels. */
  signatures?: {
    left?: { label?: string; name?: string };
    right?: { label?: string; name?: string };
  };
};

function fmtQty(n: number): string {
  // Raw quantity — no forced decimals (float artefacts trimmed only).
  return String(Math.round(n * 1000) / 1000);
}

export function buildCustomerReportHTML(input: CustomerReportInput): string {
  const brand = input.brandName || "LoadMaster";
  // Resolve column visibility (defaults to all-on so older callers behave
  // identically). "S.No / Invoice Date / Customer / Item / UOM" are always
  // shown; only the four optional columns can be hidden.
  const vc = {
    dcNo: input.visibleColumns?.dcNo ?? true,
    invoiceQty: input.visibleColumns?.invoiceQty ?? true,
    receivedQty: input.visibleColumns?.receivedQty ?? true,
    rate: input.visibleColumns?.rate ?? true,
    total: input.visibleColumns?.total ?? true,
    vehicleNo: input.visibleColumns?.vehicleNo ?? true,
  };

  // Build the header cells + a body-cell function per column, in
  // display order. This is used to keep the table, TOTAL row and
  // colspan math consistent when columns are toggled off.
  type Col = {
    header: string;
    align?: "center" | "right" | "left";
    mono?: boolean;
    cell: (r: CustomerReportRow, i: number) => string;
    /** What to show in the yellow total row for this column.
     *  `undefined` = empty cell. */
    total?: string;
    /** Approximate width hint used to distribute column widths when
     *  fewer columns are visible (matches the on-screen widths). */
    widthHint: number;
  };
  const cols: Col[] = [
    {
      header: "S.NO",
      align: "center",
      widthHint: 40,
      cell: (_r, i) => String(i + 1),
    },
    ...(vc.dcNo
      ? ([
          {
            header: "DC No",
            align: "center",
            widthHint: 90,
            cell: (r) => esc(formatDcNo(r.dcNo) || "-"),
          },
        ] as Col[])
      : []),
    {
      header: "Invoice Date",
      align: "center",
      widthHint: 90,
      cell: (r) => esc(r.invoiceDate),
    },
    {
      header: "Name of Customer",
      align: "center",
      widthHint: 140,
      cell: (r) => esc(r.customerName),
    },
    {
      header: "Description of Item",
      align: "center",
      widthHint: 130,
      cell: (r) => esc(r.itemName),
    },
    {
      header: "Uom",
      align: "center",
      widthHint: 50,
      cell: (r) => esc(r.uom),
      total: "TOTAL",
    },
    ...(vc.invoiceQty
      ? ([
          {
            header: "DC/Invoice QTY",
            align: "center",
            mono: true,
            widthHint: 90,
            cell: (r) => fmtQty(r.invoiceQty),
            total: fmtQty(input.totals.invoiceQty),
          },
        ] as Col[])
      : []),
    ...(vc.receivedQty
      ? ([
          {
            header: "Received QTY",
            align: "center",
            mono: true,
            widthHint: 90,
            cell: (r) => fmtQty(r.receivedQty),
            total: fmtQty(input.totals.receivedQty),
          },
        ] as Col[])
      : []),
    ...(vc.rate
      ? ([
          {
            header: "Rate",
            align: "center",
            mono: true,
            widthHint: 80,
            cell: (r) => esc(formatCurrency(r.rate)),
            // Rates don't sum meaningfully — total cell left blank.
            total: "",
          },
        ] as Col[])
      : []),
    ...(vc.total
      ? ([
          {
            header: "Total",
            align: "center",
            mono: true,
            widthHint: 100,
            cell: (r) => esc(formatCurrency(r.total)),
            total: esc(formatCurrency(input.totals.total)),
          },
        ] as Col[])
      : []),
    ...(vc.vehicleNo
      ? ([
          {
            header: "Vehicle No",
            align: "center",
            widthHint: 100,
            cell: (r) => esc(r.vehicleNo || "-"),
          },
        ] as Col[])
      : []),
  ];

  // Distribute the row width proportionally so column widths adapt when
  // some columns are hidden — keeps the layout clean, professional
  // and prevents unnecessary horizontal scrolling in the PDF.
  const totalHint = cols.reduce((s, c) => s + c.widthHint, 0);
  const colWidthPct = (c: Col) =>
    `${((c.widthHint / totalHint) * 100).toFixed(2)}%`;

  const alignClass = (a?: "center" | "right" | "left") =>
    a === "center" ? "c-center" : a === "right" ? "c-right" : "";

  const headerHtml = cols
    .map(
      (c) =>
        `<th class="${alignClass(c.align)}" style="width: ${colWidthPct(c)};">${esc(c.header)}</th>`,
    )
    .join("");

  const rowsHtml = input.rows
    .map(
      (r, i) =>
        `<tr>${cols
          .map(
            (c) =>
              `<td class="${alignClass(c.align)} ${c.mono ? "mono" : ""}">${c.cell(r, i)}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");

  // Total row — merge leading label-columns into a single centered
  // "TOTAL" cell that ends right before the first visible quantity column.
  const showTotalRow =
    input.rows.length > 0 && (vc.invoiceQty || vc.receivedQty || vc.total);
  let totalRowHtml = "";
  if (showTotalRow) {
    // Find the index of the first column that has a numeric total value
    // (invoiceQty or receivedQty). We span every column before it with a
    // single "TOTAL" cell right-aligned.
    const firstTotalIdx = cols.findIndex(
      (c) => c.header === "DC/Invoice QTY" || c.header === "Received QTY",
    );
    const leading = firstTotalIdx; // cols before totals
    const cells: string[] = [];
    if (leading > 0) {
      cells.push(
        `<td colspan="${leading}" class="c-center">TOTAL</td>`,
      );
    }
    for (let i = leading; i < cols.length; i++) {
      const c = cols[i];
      if (c.header === "DC/Invoice QTY") {
        cells.push(
          `<td class="c-center mono">${fmtQty(input.totals.invoiceQty)}</td>`,
        );
      } else if (c.header === "Received QTY") {
        cells.push(
          `<td class="c-center mono">${fmtQty(input.totals.receivedQty)}</td>`,
        );
      } else if (c.header === "Total") {
        cells.push(
          `<td class="c-center mono">${esc(formatCurrency(input.totals.total))}</td>`,
        );
      } else {
        cells.push(`<td></td>`);
      }
    }
    totalRowHtml = `<tr class="total-row">${cells.join("")}</tr>`;
  }

  const summaryHtml = input.materialSummary
    .map(
      (m) => `
      <tr>
        <td class="c-center">${esc(m.label)}</td>
        <td class="c-center mono">${m.loads}</td>
        <td class="c-center mono">${fmtQty(m.totalQty)}</td>
      </tr>`,
    )
    .join("");
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<title>${esc(brand)} — ${esc(input.projectTitle)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 24px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { text-align: center; margin-bottom: 14px; padding-bottom: 12px; border-bottom: 2px solid #0F172A; }
  .head .brand-row { display: flex; align-items: center; justify-content: center; gap: 16px; margin-bottom: 4px; }
  .head .brand-row img { height: 60px; max-width: 120px; object-fit: contain; }
  .brand-name { font-weight: 900; font-size: 26px; letter-spacing: 0.6px; color: #0F172A; margin: 0; text-align: left; }
  .project h2 { margin: 4px 0 0 0; color: #0F172A; font-size: 15px; font-weight: 700; }
  .date-box { display: inline-block; margin-top: 10px; border: 1px solid #111; padding: 6px 14px; font-weight: 700; font-size: 12px; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 15px; table-layout: fixed; }
  th, td { border: 1px solid #111; padding: 8px 8px; vertical-align: middle; word-wrap: break-word; overflow-wrap: anywhere; text-align: center; font-size: 15px; line-height: 1.35; }
  th { background: #F3F4F6; font-weight: 700; text-align: center; font-size: 14px; }
  .c-center { text-align: center; }
  .c-right { text-align: right; }
  .mono { font-variant-numeric: tabular-nums; font-family: "Courier New", monospace; font-size: 15px; }
  tr.total-row td { background: #FEF9C3; font-weight: 800; font-size: 15px; }
  h3 { margin: 20px 0 8px; font-size: 15px; }
  .summary-tbl { max-width: 520px; }
  .summary-tbl th { background: #E5E7EB; }
  .summary-tbl tr.grand td { background: #FEF08A; font-weight: 900; }
  .sign-block { margin-top: 40px; display: flex; justify-content: space-between; gap: 48px; }
  .sign-cell { flex: 1; text-align: center; }
  .sign-line { border-top: 1px solid #111; margin: 44px 12px 6px; }
  .sign-label { font-weight: 700; font-size: 12px; color: #0F172A; }
  .sign-sub { font-size: 11px; color: #0F172A; margin-top: 2px; font-weight: 600; }
  .foot { margin-top: 18px; font-size: 11px; color: #64748B; }
</style>
</head>
<body>
  <div class="head">
    <div class="brand-row">
      ${input.brandLogo && pdfBrandParts(true).showLogo ? `<img src="${esc(input.brandLogo)}" alt="logo"/>` : ""}
      ${pdfBrandParts(!!input.brandLogo).showName ? `<div class="brand-name">${esc(brand)}</div>` : ""}
    </div>
    <div class="project"><h2>${esc(input.projectTitle)}</h2></div>
    <div class="date-box">${esc(input.dateRangeLabel)}</div>
  </div>
  <table>
    <thead>
      <tr>${headerHtml}</tr>
    </thead>
    <tbody>
      ${
        rowsHtml ||
        `<tr><td colspan="${cols.length}" class="c-center" style="padding:12px; color:#64748B;">No trips found for the selected filters.</td></tr>`
      }
      ${totalRowHtml}
    </tbody>
  </table>
  <h3>Material-wise Summary</h3>
  <table class="summary-tbl">
    <thead>
      <tr>
        <th>Material</th>
        <th>No. of Loads</th>
        <th>Total Qty</th>
      </tr>
    </thead>
    <tbody>
      ${summaryHtml}
      <tr class="grand">
        <td>GRAND TOTAL</td>
        <td class="mono">${input.grandTotals.loads}</td>
        <td class="mono">${fmtQty(input.grandTotals.totalQty)}</td>
      </tr>
    </tbody>
  </table>
  <!-- Signature block — two configurable slots ("Prepared by" /
       "Received by" by default, but callers can override with any
       role names + names/labels). Generous vertical space above the
       line so a pen signature fits comfortably. -->
  ${(() => {
    const leftLabel = (input.signatures?.left?.label ?? "Prepared by").trim() || "Prepared by";
    const leftName = (input.signatures?.left?.name ?? brand).trim();
    const rightLabel = (input.signatures?.right?.label ?? "Received by").trim() || "Received by";
    const rightName = (input.signatures?.right?.name ?? "Customer").trim();
    return `<div class="sign-block">
    <div class="sign-cell">
      <div class="sign-line"></div>
      <div class="sign-label">${esc(leftLabel)}</div>
      ${leftName ? `<div class="sign-sub">${esc(leftName)}</div>` : ""}
    </div>
    <div class="sign-cell">
      <div class="sign-line"></div>
      <div class="sign-label">${esc(rightLabel)}</div>
      ${rightName ? `<div class="sign-sub">${esc(rightName)}</div>` : ""}
    </div>
  </div>`;
  })()}
  <div class="foot">Generated by ${esc(brand)} — Customer Aggregate Report</div>
</body></html>`;
}

/** Plain-text one-liner used when sharing the report via WhatsApp. */
export function buildCustomerReportSummary(input: CustomerReportInput): string {
  const lines = [
    `${input.brandName || "LoadMaster"} — ${input.projectTitle}`,
    input.dateRangeLabel,
    "",
    `Total Loads: ${input.grandTotals.loads}`,
    `Total Received: QTY ${fmtQty(input.grandTotals.totalQty)}`,
    "",
    "Material-wise:",
    ...input.materialSummary.map(
      (m) => `• ${m.label}: ${m.loads} loads (QTY ${fmtQty(m.totalQty)})`,
    ),
  ];
  return lines.join("\n");
}
