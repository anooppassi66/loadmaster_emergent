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
    header: "INVOICE",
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
    signatureLabel: "Signature",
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
 * Renders Bill 2 to match the reference screenshot exactly:
 *   - Centered `INVOICE` title (letter-spaced, dot-matrix look)
 *   - Dashed rule under the title
 *   - 2-column info block:
 *       RST NO.   : …             VEHICLE NO. : …
 *       CUSTOMER  : …             MATERIAL    : …
 *   - Dashed rule
 *   - 3-row weight block:
 *       GROSS weight : … Kgs.   OUT DATE: …    OUT TIME: …
 *       TARE  weight : … Kgs.   IN DATE:  …    IN TIME:  …
 *       NET   weight : … Kgs.   CHARGES: Rs. …
 *   - Dashed rule
 *   - "Signature" label at the bottom-left (no "OPERATOR'S" prefix — user
 *     can still customise the label per bill from the form).
 *
 * DC NO / SOURCE are intentionally omitted per the new spec, even though
 * the Bill2Data model still carries them for backwards-compat with older
 * saved bills.
 */
export function buildBill2HTML(d: Bill2Data): string {
  // Fixed-width column helpers so alignment survives long values.
  const col = (v: string, w: number) => {
    const s = (v || "").toString();
    return s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length);
  };
  // Right-pad the label column so ":" always lines up nicely between rows.
  const lbl = (v: string, w: number) => col(v, w);

  // Row 1-2 (info) — RST/VEHICLE and CUSTOMER/MATERIAL. Widths tuned so
  // "RST NO." aligns with "CUSTOMER" and "VEHICLE NO." with "MATERIAL",
  // matching the reference screenshot exactly.
  const infoBlock = [
    `${lbl("RST NO.", 10)}: ${col(d.ticketNo, 22)}${lbl("VEHICLE NO.", 14)}: ${d.vehicleNo}`,
    `${lbl("CUSTOMER", 10)}: ${col(d.customer, 22)}${lbl("MATERIAL", 14)}: ${d.material}`,
  ].join("\n");

  // Row 3-5 (weights) — GROSS/OUT, TARE/IN, NET/CHARGES. NO width-padding
  // on the weight numbers themselves — the reference prints them with a
  // single space before "Kgs." (e.g. "51200 Kgs.  OUT DATE: ...").
  // Padding after "Kgs." keeps the OUT/IN DATE columns aligned across rows
  // when weight strings are different widths.
  const kgs = (n: string) => `${n || ""} Kgs.`;
  const kgsCol = 12; // room for "999999 Kgs." plus a couple of trailing spaces
  const weighBlock = [
    `GROSS weight : ${col(kgs(d.grossWeight), kgsCol)} OUT DATE: ${d.grossDate}  OUT TIME: ${d.grossTime}`,
    `TARE  weight : ${col(kgs(d.tareWeight), kgsCol)} IN DATE:  ${d.tareDate}  IN TIME:  ${d.tareTime}`,
    `NET   weight : ${col(kgs(d.netWeight), kgsCol)} CHARGES: Rs. ${d.charges || "0"}`,
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=760, initial-scale=1" />
<title>Invoice · ${esc(d.ticketNo) || "—"}</title>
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
    /* Space Mono ships slashed zeros by default — closest visual match
       to the reference dot-matrix receipt. VT323 is the vintage backup
       and Courier is the final offline safety net. Regular weight this
       time (matches the reference which is thinner than Bill 1). */
    font-family: 'Space Mono', 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 400;
    font-size: 14px;
    line-height: 1.55;
    padding: 22px 30px;
    min-width: 760px;
    font-feature-settings: "zero" on, "ss01" on;
  }
  .slip { max-width: 760px; margin: 0 auto; }
  .header {
    text-align: center;
    font-size: 22px;
    letter-spacing: 6px;
    margin: 6px 0 10px;
    font-weight: 400;
  }
  hr.rule {
    border: none;
    border-top: 1px dashed #444;
    margin: 6px 0;
  }
  pre.content {
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
    line-height: inherit;
    margin: 6px 0;
    white-space: pre;
    /* Reference uses default Space Mono spacing — no extra letter-spacing
       so the character widths match the screenshot exactly. */
    letter-spacing: 0;
    font-feature-settings: "zero" on, "ss01" on;
  }
  .sig {
    text-align: left;
    margin-top: 18px;
    font-size: 14px;
    letter-spacing: 2px;
    /* Reserve some space under the label so pen signatures have room. */
    padding-bottom: 40px;
  }
  @media print {
    body { padding: 6mm 8mm; min-width: 0; font-size: 13px; }
    .slip { max-width: none; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="header">${esc(d.header || "INVOICE")}</div>
    <hr class="rule" />
<pre class="content">${esc(infoBlock)}</pre>
    <hr class="rule" />
<pre class="content">${esc(weighBlock)}</pre>
    <hr class="rule" />
    <div class="sig">${esc(d.signatureLabel || "Signature")}</div>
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
 * Renders Bill 3 to match the dot-matrix printer output exactly:
 *   - Small monospaced dot-matrix font (Space Mono) throughout
 *   - Very compact size — the whole slip sits in a small region with
 *     generous white space around it
 *   - `INVOICE` centered at the top, letter-spaced
 *   - Left / right two-column info block (fixed CSS grid so alignment
 *     never shifts regardless of value length)
 *   - Thin horizontal rule
 *   - Client / Material on the left (a hair bolder like the reference),
 *     G.W / T.W / N.W on the right with letter-spaced weight numbers
 *   - No boxes, borders, colours — pure text
 */
export function buildBill3HTML(d: Bill3Data): string {
  const dateLbl = fmtNiceDate(d.date);
  const inLbl = `${fmtNiceDate(d.inDate)} ${fmt12Time(d.inTime)}`;
  const outLbl = `${fmtNiceDate(d.outDate)} ${fmt12Time(d.outTime)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=760, initial-scale=1" />
<title>Invoice · ${esc(d.dcNo) || "—"}</title>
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
    /* Dot-matrix monospaced stack — Space Mono ships slashed zeros by
       default and renders as the printer output in the reference. All
       three fallbacks (VT323, Courier, Menlo) are also monospaced so
       character widths stay fixed if the primary can't load. */
    font-family: 'Space Mono', 'VT323', 'Courier New', 'Courier', 'Menlo', monospace;
    font-weight: 400;
    /* Small — the reference is a compact printer slip, not a full page. */
    font-size: 11px;
    line-height: 1.7;
    color: #111;
    /* Lots of white space around the content so it feels like the small
       receipt sitting on a large paper roll — matches the reference. */
    padding: 40px 60px 90px 60px;
    /* No min-width — the slip should fill whatever width the WebView
       or PDF viewport gives it. Fixing min-width was pushing the slip
       off centre on Android. */
    font-feature-settings: "zero" on, "ss01" on;
  }
  /* Slip fills the padded body content-box exactly, so text-align
     center on the title lands directly over the middle of the
     horizontal rule below (both share the same 100% width). */
  .slip { width: 100%; margin: 0; }
  .title {
    text-align: center;
    font-size: 12px;
    font-weight: 400;
    letter-spacing: 3px;
    margin-bottom: 18px;
  }
  /* Two-column info block — fixed 45/55 split so left column has room
     for the values and the right column doesn't push time strings off. */
  .grid {
    display: grid;
    grid-template-columns: 45% 55%;
    column-gap: 0;
  }
  .col-left { padding-right: 10px; }
  /* Info rows: fixed label column so values line up under each other. */
  .kv-row {
    display: grid;
    grid-template-columns: 90px 1fr;
    align-items: baseline;
    margin-bottom: 1px;
  }
  .kv-label { color: #222; font-weight: 400; }
  .kv-val { color: #111; font-weight: 400; }
  hr.line {
    border: none;
    border-top: 1px solid #555;
    margin: 10px 0 10px;
  }
  /* Client / Material — slightly bolder than the info rows above, per
     the reference photo. Same label column so the ":" sits neatly. */
  .cm-row {
    display: grid;
    grid-template-columns: 90px auto 1fr;
    column-gap: 4px;
    align-items: baseline;
    margin-bottom: 1px;
  }
  .cm-label { color: #111; font-weight: 700; }
  .cm-sep { color: #111; font-weight: 700; }
  .cm-val { color: #111; font-weight: 700; padding-left: 2px; }
  /* Weight rows: G.W / T.W / N.W with the value + MT letter-spaced so
     digits sit apart just like the printer output. Values are the same
     size as the labels — the reference is NOT oversized. */
  .wt-row {
    display: grid;
    grid-template-columns: 40px 1fr;
    column-gap: 14px;
    align-items: baseline;
    margin-bottom: 1px;
  }
  .wt-label {
    font-size: 11px;
    color: #222;
    font-weight: 400;
  }
  .wt-value {
    font-size: 13px;
    font-weight: 400;
    letter-spacing: 3px;
    white-space: nowrap;
    color: #111;
    font-variant-numeric: tabular-nums;
  }
  .wt-unit {
    padding-left: 10px;
    font-size: 13px;
    font-weight: 400;
    letter-spacing: 3px;
  }
  @media print {
    body { padding: 12mm 14mm 28mm 14mm; min-width: 0; font-size: 10px; }
    .slip { max-width: none; }
    .title { font-size: 11px; }
    .wt-value, .wt-unit { font-size: 12px; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="title">INVOICE</div>

    <div class="grid">
      <div class="col-left">
        <div class="kv-row"><span class="kv-label">DC No</span><span class="kv-val">${esc(d.dcNo)}</span></div>
        <div class="kv-row"><span class="kv-label">Date</span><span class="kv-val">${esc(dateLbl)}</span></div>
      </div>
      <div>
        <div class="kv-row"><span class="kv-label">Vehicle No</span><span class="kv-val">${esc(d.vehicleNo)}</span></div>
        <div class="kv-row"><span class="kv-label">In Time</span><span class="kv-val">${esc(inLbl)}</span></div>
        <div class="kv-row"><span class="kv-label">Out Time</span><span class="kv-val">${esc(outLbl)}</span></div>
      </div>
    </div>

    <hr class="line" />

    <div class="grid">
      <div class="col-left">
        <div class="cm-row"><span class="cm-label">Client</span><span class="cm-sep">:</span><span class="cm-val">${esc(d.client)}</span></div>
        <div class="cm-row"><span class="cm-label">Material</span><span class="cm-sep">:</span><span class="cm-val">${esc(d.material)}</span></div>
      </div>
      <div>
        <div class="wt-row"><span class="wt-label">G.W</span><span class="wt-value">${esc(d.gwMT)}<span class="wt-unit">MT</span></span></div>
        <div class="wt-row"><span class="wt-label">T.W</span><span class="wt-value">${esc(d.twMT)}<span class="wt-unit">MT</span></span></div>
        <div class="wt-row"><span class="wt-label">N.W</span><span class="wt-value">${esc(d.nwMT)}<span class="wt-unit">MT</span></span></div>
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
