import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

/**
 * Bills feature — manual-entry weighbridge / invoice slips.
 * Multiple print templates ship with the app; the ONE the user picks at
 * creation time is saved on the record so reopening/reprinting always uses
 * the same design (no cross-template mixing).
 *
 * Stored locally in AsyncStorage under `gsm:bills` — backend sync can be
 * layered on later without changing the shape.
 */

export type BillTemplateId = "bill1" | "bill2" | "bill3";

/** Manual-entry payload for the Bill 2 (weighbridge slip) template. */
export type Bill2Data = {
  header: string; // Small "invoice" title
  ticketNo: string; // RST No.
  customer: string;
  vehicleNo: string;
  material: string;
  dcNo: string; // DC No. (added for screenshot-1 layout)
  source: string; // Source (added for screenshot-1 layout)
  grossWeight: string; // KG
  grossDate: string; // DD/MM/YYYY as printed (Out)
  grossTime: string; // HH:mm
  tareWeight: string;
  tareDate: string; // (In)
  tareTime: string;
  netWeight: string;
  charges: string; // Retained on the record but hidden on this print template
  signatureLabel: string; // default "OPERATOR'S SIGNATURE:"
  footerNote: string; // legacy field — no longer rendered
};

export type Bill = {
  id: string;
  template: BillTemplateId;
  createdAt: string;
  updatedAt: string;
  bill1?: Bill1Data;
  bill2?: Bill2Data;
  bill3?: Bill3Data;
};

/** Manual-entry payload for the Bill 1 (weighbridge slip with Address + Charges). */
export type Bill1Data = {
  rstNo: string;
  dcNo: string;
  address: string; // multi-line free text
  vehicleNo: string; // rendered top-right, large
  partyName: string;
  material: string;
  grossWeight: string; // kg
  grossDate: string; // DD/MM/YYYY
  grossTime: string; // HH:mm
  tareWeight: string;
  tareDate: string;
  tareTime: string;
  netWeight: string; // auto = gross - tare
  charges: string; // Rs
};

/** Manual-entry payload for the Bill 3 (office-invoice) template. */
export type Bill3Data = {
  dcNo: string;
  date: string; // DD/MM/YYYY (rendered as "31 Jul 2026")
  vehicleNo: string;
  inDate: string;
  inTime: string; // HH:mm 24-h (rendered as "11:07 PM")
  outDate: string;
  outTime: string;
  client: string;
  material: string;
  gwMT: string; // Gross Weight in MT (e.g. "46.070")
  twMT: string; // Tare Weight in MT
  nwMT: string; // Net Weight in MT (auto = gw - tw)
};

const K = "gsm:bills";

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function listBills(): Promise<Bill[]> {
  const raw = await AsyncStorage.getItem(K);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Bill[];
  } catch {
    return [];
  }
}

export async function getBill(id: string): Promise<Bill | null> {
  const all = await listBills();
  return all.find((b) => b.id === id) || null;
}

export async function saveBill(
  input:
    | (Omit<Bill, "id" | "createdAt" | "updatedAt"> & { id?: string })
    | Bill,
): Promise<Bill> {
  const all = await listBills();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = all.findIndex((b) => b.id === input.id);
    if (idx >= 0) {
      const merged: Bill = {
        ...all[idx],
        ...input,
        updatedAt: now,
      } as Bill;
      all[idx] = merged;
      await AsyncStorage.setItem(K, JSON.stringify(all));
      return merged;
    }
  }
  const created: Bill = {
    ...(input as any),
    id: input.id || uid(),
    createdAt: now,
    updatedAt: now,
  };
  all.unshift(created);
  await AsyncStorage.setItem(K, JSON.stringify(all));
  return created;
}

export async function deleteBill(id: string): Promise<void> {
  const all = await listBills();
  await AsyncStorage.setItem(K, JSON.stringify(all.filter((b) => b.id !== id)));
}

// ---------------- Defaults ----------------

export function emptyBill2(): Bill2Data {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return {
    header: "invoice",
    ticketNo: "",
    customer: "",
    vehicleNo: "",
    material: "",
    dcNo: "",
    source: "",
    grossWeight: "",
    grossDate: date,
    grossTime: time,
    tareWeight: "",
    tareDate: date,
    tareTime: time,
    netWeight: "",
    charges: "0",
    signatureLabel: "OPERATOR'S SIGNATURE:",
    footerNote: "",
  };
}

// ---------------- HTML render — Bill 2 (weighbridge slip) ----------------

function esc(s: string | undefined): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Renders Bill 2 exactly like the compact weighbridge receipt shown in
 * reference screenshot 1 — small dot-matrix `invoice` title top-right, a
 * dashed rule, RST/VEHICLE/CUSTOMER/MATERIAL/DC/SOURCE block, another
 * dashed rule, GROSS/TARE/NET rows with per-line DATE + TIME, closing
 * dashed rule and OPERATOR'S SIGNATURE.
 */
export function buildBill2HTML(d: Bill2Data): string {
  // Keep every column pinned at a fixed monospace width so entered data
  // never breaks alignment across the receipt.
  const col = (v: string, w: number) => {
    const s = (v || "").toString();
    return s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length);
  };

  // Left column ~40 chars, right column starts after it. Slightly wider
  // than the reference so long plates / customer names still fit.
  const infoBlock = [
    `RST NO   : ${col(d.ticketNo, 28)}VEHICLE NO. ${d.vehicleNo}`,
    `CUSTOMER : ${col(d.customer, 28)}MATERIAL   : ${d.material}`,
    `DC NO    : ${col(d.dcNo, 28)}SOURCE     : ${d.source}`,
  ].join("\n");

  const weighBlock = [
    `GROSS WT : ${col(d.grossWeight, 8)}KG   DATE:${col(d.grossDate, 12)}TIME:${d.grossTime}`,
    `TARE  WT : ${col(d.tareWeight, 8)}KG   DATE:${col(d.tareDate, 12)}TIME:${d.tareTime}`,
    `NET   WT : ${col(d.netWeight, 8)}KG`,
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=740, initial-scale=1" />
<title>Weighbridge Slip · ${esc(d.ticketNo) || "—"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=VT323&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    /* Space Mono ships slashed zeros by default — matches the reference
       weighbridge slip much closer than plain Courier. VT323 sits as the
       secondary fallback for the classic dot-matrix vibe, then Courier
       for offline safety. Bold weight gives the chunky impact-printer
       stroke seen on the photo. */
    font-family: 'Space Mono', 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 700;
    font-size: 14px;
    line-height: 1.4;
    padding: 18px 26px;
    min-width: 740px;
    /* Enable slashed-zero stylistic set on renderers that support it (a
       no-op on fonts that don't; safe to keep on for everyone). */
    font-feature-settings: "zero" on, "ss01" on;
  }
  .slip { max-width: 740px; margin: 0 auto; }
  .header {
    text-align: center;
    font-size: 20px;
    letter-spacing: 3px;
    margin-bottom: 6px;
  }
  hr.rule {
    border: none;
    border-top: 1px dashed #333;
    margin: 4px 0;
  }
  pre.content {
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
    line-height: inherit;
    margin: 6px 0;
    white-space: pre;
    letter-spacing: 0.4px;
    font-feature-settings: "zero" on, "ss01" on;
  }
  .sig {
    text-align: left;
    margin-top: 14px;
    font-size: 14px;
    letter-spacing: 0.8px;
  }
  @media print {
    body { padding: 6mm 8mm; min-width: 0; font-size: 13px; }
    .slip { max-width: none; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="header">${esc(d.header)}</div>
    <hr class="rule" />
<pre class="content">${esc(infoBlock)}</pre>
    <hr class="rule" />
<pre class="content">${esc(weighBlock)}</pre>
    <hr class="rule" />
    <div class="sig">${esc(d.signatureLabel)}</div>
  </div>
</body>
</html>`;
}

/** Convenience — picks the correct HTML builder for a saved bill. */
export function buildBillHTML(bill: Bill): string {
  if (bill.template === "bill1" && bill.bill1) return buildBill1HTML(bill.bill1);
  if (bill.template === "bill2" && bill.bill2) return buildBill2HTML(bill.bill2);
  if (bill.template === "bill3" && bill.bill3) return buildBill3HTML(bill.bill3);
  return `<!DOCTYPE html><html><body style="font-family:monospace;padding:24px">
    <h3>Template not implemented yet</h3>
  </body></html>`;
}

// ---------------- Bill 1 defaults + render ----------------

export function emptyBill1(): Bill1Data {
  const now = new Date();
  const date = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return {
    rstNo: "",
    dcNo: "",
    address: "",
    vehicleNo: "",
    partyName: "",
    material: "",
    grossWeight: "",
    grossDate: date,
    grossTime: time,
    tareWeight: "",
    tareDate: date,
    tareTime: time,
    netWeight: "",
    charges: "0",
  };
}

/**
 * Renders Bill 1 exactly like the reference photo:
 * centered INVOICE, top-right vehicle number, RST/DC/Address on the left,
 * Party name/Material on the right, dashed rules between sections, then
 * Gross/Tare/Net with kg + Date/Time, closing dashed rule + Charges.
 * Same Space Mono + dot-matrix font stack as Bill 2 (same visual style).
 */
export function buildBill1HTML(d: Bill1Data): string {
  // Pad helper for column-aligned monospace rendering.
  const col = (v: string, w: number) => {
    const s = (v || "").toString();
    return s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length);
  };

  // The address is free-form multi-line; join manually so column widths
  // stay accurate on every line.
  const addressLines = (d.address || "").split(/\r?\n/);
  const firstAddr = addressLines[0] || "";
  const restAddr = addressLines
    .slice(1)
    .map((l) => `              ${l}`) // indent under the "Address :" column
    .join("\n");

  const infoBlock = [
    `RST No.    : ${col(d.rstNo, 34)}`,
    `DC NO      : ${col(d.dcNo, 34)}Party name : ${d.partyName}`,
    `Address    : ${col(firstAddr, 34)}MATERIAL   : ${d.material}`,
    restAddr,
  ]
    .filter(Boolean)
    .join("\n");

  const weighBlock = [
    `Gross :  ${col(d.grossWeight, 7)}kg    Date: ${col(d.grossDate, 12)}Time:  ${d.grossTime}`,
    `Tare  :  ${col(d.tareWeight, 7)}kg    Date: ${col(d.tareDate, 12)}Time:  ${d.tareTime}`,
    `Net   :  ${col(d.netWeight, 7)}kg`,
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=820, initial-scale=1" />
<title>Invoice · ${esc(d.rstNo) || "—"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=VT323&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: 'Space Mono', 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 700;
    font-size: 14px;
    line-height: 1.4;
    padding: 22px 32px;
    min-width: 820px;
    font-feature-settings: "zero" on, "ss01" on;
  }
  .slip { max-width: 820px; margin: 0 auto; position: relative; }
  .title {
    text-align: center;
    font-size: 20px;
    letter-spacing: 6px;
    margin-bottom: 6px;
  }
  .vehicle {
    /* Prominent plate top-right, per reference photo */
    position: absolute;
    top: 34px;
    right: 0;
    font-size: 18px;
    letter-spacing: 2px;
  }
  hr.rule {
    border: none;
    border-top: 1px dashed #333;
    margin: 6px 0;
  }
  pre.content {
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
    line-height: inherit;
    margin: 8px 0;
    white-space: pre;
    letter-spacing: 0.4px;
    font-feature-settings: "zero" on, "ss01" on;
  }
  .charges {
    margin-top: 10px;
    letter-spacing: 0.6px;
  }
  @media print {
    body { padding: 6mm 8mm; min-width: 0; font-size: 13px; }
    .slip { max-width: none; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="title">INVOICE</div>
    <div class="vehicle">${esc(d.vehicleNo)}</div>
    <hr class="rule" />
<pre class="content">${esc(infoBlock)}</pre>
    <hr class="rule" />
<pre class="content">${esc(weighBlock)}</pre>
    <hr class="rule" />
    <div class="charges">Charges  : Rs   ${esc(d.charges || "0")}</div>
    <hr class="rule" />
  </div>
</body>
</html>`;
}

// ---------------- Bill 3 defaults + render ----------------

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function _pad2(n: number) {
  return String(n).padStart(2, "0");
}

/** DD/MM/YYYY → "31 Jul 2026" (the Bill 3 receipt format). */
function fmtNiceDate(v: string): string {
  const m = v?.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return v || "";
  const dd = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const yyyy = m[3];
  return `${_pad2(dd)} ${MONTHS_SHORT[(mm - 1) % 12]} ${yyyy}`;
}

/** HH:mm (24-h) → "11:07 PM" for the receipt output. */
function fmt12Time(v: string): string {
  const m = v?.trim().match(/^(\d{1,2}):(\d{1,2})$/);
  if (!m) return v || "";
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return `${_pad2(h)}:${_pad2(min)} ${ampm}`;
}

export function emptyBill3(): Bill3Data {
  const now = new Date();
  const date = `${_pad2(now.getDate())}/${_pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
  const time = `${_pad2(now.getHours())}:${_pad2(now.getMinutes())}`;
  return {
    dcNo: "",
    date,
    vehicleNo: "",
    inDate: date,
    inTime: time,
    outDate: date,
    outTime: time,
    client: "",
    material: "",
    gwMT: "",
    twMT: "",
    nwMT: "",
  };
}

/**
 * Renders Bill 3 as a print-ready HTML doc matching the reference photo:
 * centered INVOICE title, two-column info block (DC/Date on left, Vehicle/
 * In-Out times on right), single horizontal rule, weight block with
 * Client/Material on the left and G.W/T.W/N.W in MT on the right. Uses a
 * clean sans-serif rather than dot-matrix — this template is intentionally
 * a corporate office invoice look, not a weighbridge slip.
 */
export function buildBill3HTML(d: Bill3Data): string {
  const gw = fmtNiceDate(d.date); // for Date row
  const inLbl = `${fmtNiceDate(d.inDate)} ${fmt12Time(d.inTime)}`;
  const outLbl = `${fmtNiceDate(d.outDate)} ${fmt12Time(d.outTime)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=760, initial-scale=1" />
<title>Invoice · ${esc(d.dcNo) || "—"}</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #111111;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    /* Clean sans-serif — matches the reference invoice aesthetic (not a
       dot-matrix slip). Size kept modest so on-screen preview and printed
       PDF both mirror the reference photo. */
    font-family: 'Helvetica Neue', Helvetica, Arial, 'Segoe UI', system-ui, sans-serif;
    font-size: 14px;
    line-height: 1.45;
    color: #222;
    padding: 28px 34px;
    min-width: 760px;
  }
  .slip { max-width: 760px; margin: 0 auto; }
  .title {
    text-align: center;
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 6px;
    margin-bottom: 22px;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 30px;
  }
  .kv-row { display: flex; margin-bottom: 6px; }
  .kv-label {
    min-width: 90px;
    letter-spacing: 1px;
    color: #333;
  }
  .kv-val {
    font-weight: 500;
    letter-spacing: 1.2px;
    color: #111;
  }
  hr.line {
    border: none;
    border-top: 1px solid #666;
    margin: 14px 0 16px;
  }
  .wt-row { display: flex; align-items: baseline; margin-bottom: 4px; }
  .wt-label {
    min-width: 60px;
    letter-spacing: 1px;
    color: #333;
  }
  .wt-val {
    font-size: 20px;
    font-weight: 500;
    letter-spacing: 3px;
    color: #111;
  }
  .wt-unit {
    font-size: 20px;
    letter-spacing: 3px;
    padding-left: 10px;
  }
  @media print {
    body { padding: 8mm 10mm; min-width: 0; }
    .slip { max-width: none; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="title">I N V O I C E</div>

    <div class="grid">
      <div>
        <div class="kv-row"><span class="kv-label">DC No</span><span class="kv-val">${esc(d.dcNo)}</span></div>
        <div class="kv-row"><span class="kv-label">Date</span><span class="kv-val">${esc(gw)}</span></div>
      </div>
      <div>
        <div class="kv-row"><span class="kv-label">Vehicle No</span><span class="kv-val">${esc(d.vehicleNo)}</span></div>
        <div class="kv-row"><span class="kv-label">In Time</span><span class="kv-val">${esc(inLbl)}</span></div>
        <div class="kv-row"><span class="kv-label">Out Time</span><span class="kv-val">${esc(outLbl)}</span></div>
      </div>
    </div>

    <hr class="line" />

    <div class="grid">
      <div>
        <div class="kv-row"><span class="kv-label">Client</span>: <span class="kv-val" style="padding-left:6px">${esc(d.client)}</span></div>
        <div class="kv-row"><span class="kv-label">Material</span>: <span class="kv-val" style="padding-left:6px">${esc(d.material)}</span></div>
      </div>
      <div>
        <div class="wt-row"><span class="wt-label">G.W</span><span class="wt-val">${esc(d.gwMT)}</span><span class="wt-unit">MT</span></div>
        <div class="wt-row"><span class="wt-label">T.W</span><span class="wt-val">${esc(d.twMT)}</span><span class="wt-unit">MT</span></div>
        <div class="wt-row"><span class="wt-label">N.W</span><span class="wt-val">${esc(d.nwMT)}</span><span class="wt-unit">MT</span></div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// ---------------- Sharing helpers ----------------

/** Compact plain-text summary used as the WhatsApp message body. */
export function buildBillSummary(bill: Bill): string {
  if (bill.template === "bill1" && bill.bill1) {
    const d = bill.bill1;
    return [
      `*INVOICE*`,
      "",
      `RST No.: ${d.rstNo || "-"}  ${d.vehicleNo ? "· " + d.vehicleNo : ""}`,
      d.dcNo ? `DC No.: ${d.dcNo}` : "",
      d.partyName ? `Party: ${d.partyName}` : "",
      `Material: ${d.material || "-"}`,
      d.address ? `Address: ${d.address}` : "",
      "",
      `Gross: ${d.grossWeight || "0"} kg  ·  ${d.grossDate} ${d.grossTime}`,
      `Tare:  ${d.tareWeight || "0"} kg  ·  ${d.tareDate} ${d.tareTime}`,
      `Net:   ${d.netWeight || "0"} kg`,
      `Charges: Rs ${d.charges || "0"}`,
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (bill.template === "bill2" && bill.bill2) {
    const d = bill.bill2;
    const lines = [
      `*Invoice*`,
      "",
      `RST No.: ${d.ticketNo || "-"}`,
      `Vehicle No.: ${d.vehicleNo || "-"}`,
      `Customer: ${d.customer || "-"}`,
      `Material: ${d.material || "-"}`,
      d.dcNo ? `DC No.: ${d.dcNo}` : "",
      d.source ? `Source: ${d.source}` : "",
      "",
      `Gross: ${d.grossWeight || "0"} Kg  ·  ${d.grossDate} ${d.grossTime}`,
      `Tare:  ${d.tareWeight || "0"} Kg  ·  ${d.tareDate} ${d.tareTime}`,
      `Net:   ${d.netWeight || "0"} Kg`,
    ].filter(Boolean);
    return lines.join("\n");
  }
  if (bill.template === "bill3" && bill.bill3) {
    const d = bill.bill3;
    const inLbl = `${fmtNiceDate(d.inDate)} ${fmt12Time(d.inTime)}`;
    const outLbl = `${fmtNiceDate(d.outDate)} ${fmt12Time(d.outTime)}`;
    return [
      `*INVOICE*`,
      "",
      `DC No: ${d.dcNo || "-"}`,
      `Date:  ${fmtNiceDate(d.date)}`,
      `Vehicle No: ${d.vehicleNo || "-"}`,
      `In Time:  ${inLbl}`,
      `Out Time: ${outLbl}`,
      `Client: ${d.client || "-"}`,
      `Material: ${d.material || "-"}`,
      "",
      `G.W: ${d.gwMT || "0"} MT`,
      `T.W: ${d.twMT || "0"} MT`,
      `N.W: ${d.nwMT || "0"} MT`,
    ].join("\n");
  }
  return "Bill from GSM Suppliers";
}

/**
 * One-tap WhatsApp share. On native we first generate a PDF and then open
 * the system share sheet (WhatsApp is a top-choice in every device's
 * sheet, so it becomes effectively one tap). On web we open
 * `https://wa.me/?text=` with the summary text, since the browser sheet
 * can't attach a file directly.
 */
export async function shareBillToWhatsApp(bill: Bill): Promise<void> {
  const summary = buildBillSummary(bill);
  const html = buildBillHTML(bill);

  if (Platform.OS === "web") {
    // Web: no PDF attachment support in wa.me — send the summary text and
    // open the PDF in a new tab so the user can download and attach.
    try {
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      /* noop */
    }
    const waUrl = `https://wa.me/?text=${encodeURIComponent(summary)}`;
    window.open(waUrl, "_blank");
    return;
  }

  // Native: try to open WhatsApp directly with a text body first (fast
  // path for users who want to type/paste in the chat), and always fall
  // through to the share sheet with the PDF so the file can be attached.
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: "Share bill via WhatsApp",
      UTI: "com.adobe.pdf",
    });
  } else {
    // Fallback — deep-link into WhatsApp with just the text summary.
    const waUrl = `whatsapp://send?text=${encodeURIComponent(summary)}`;
    const supported = await Linking.canOpenURL(waUrl);
    if (supported) await Linking.openURL(waUrl);
  }
}
