import AsyncStorage from "@react-native-async-storage/async-storage";
import { formatDate } from "./dateFormat";
import * as Linking from "expo-linking";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { SPACE_MONO_BASE64 } from "./spacemono-base64";
import { VT323_BASE64 } from "./vt323-base64";
import { DOT_MATRIX_QUAD_BASE64 } from "./dotmatrixquad-base64";
import { docFileName, writeNamedPdf } from "./pdf";

/**
 * Inline @font-face rule that guarantees the printed bill renders in
 * the same SpaceMono digital-mono font as the in-app data-entry form
 * — even when the device has no internet. We keep the Google Fonts
 * `<link>` too so browsers with a warm cache/network can serve the
 * font faster; the embedded copy is a hard offline fallback.
 */
const EMBEDDED_SPACE_MONO_FACE = `
  @font-face {
    font-family: 'Space Mono';
    src: url(data:font/ttf;base64,${SPACE_MONO_BASE64}) format('truetype');
    font-weight: 400;
    font-style: normal;
    font-display: swap;
  }
`;

/**
 * Inline @font-face rule for VT323 — used on Bill 1 to reproduce the
 * authentic dot-matrix printer aesthetic requested by the client
 * (closest free-license equivalent to the commercial "DotMatrix"
 * family). Embedded as base64 so PDF export + offline print both
 * carry the font, no fallback to Courier / Space Mono during
 * printing.
 */
const EMBEDDED_VT323_FACE = `
  @font-face {
    font-family: 'VT323';
    src: url(data:font/ttf;base64,${VT323_BASE64}) format('truetype');
    font-weight: 400;
    font-style: normal;
    font-display: block;
  }
`;

/**
 * Inline @font-face rule for Dot Matrix Quad — the client's chosen
 * typeface for Bill 1 (SIL Open Font License, Stefan Schmidt). This is
 * the exact dot-matrix style from their reference sample. Embedded as
 * base64 so PDF export + offline print both carry the font; VT323 and
 * Space Mono remain in the stack purely as safety fallbacks.
 */
const EMBEDDED_DOT_MATRIX_QUAD_FACE = `
  @font-face {
    font-family: 'DotMatrix Quad';
    src: url(data:font/ttf;base64,${DOT_MATRIX_QUAD_BASE64}) format('truetype');
    font-weight: 400;
    font-style: normal;
    font-display: block;
  }
`;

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
  address: string; // multi-line free text — line1 = business name, line2/3 = address/pin
  vehicleNo: string;
  partyName: string;
  material: string;
  tptName?: string;
  invoiceNo?: string;
  grossWeight: string; // kg
  grossDate: string; // DD/MM/YYYY
  grossTime: string; // HH:mm
  tareWeight: string;
  tareDate: string;
  tareTime: string;
  netWeight: string; // auto = gross - tare
  charges: string; // Rs
  /** Two-line centered footer at the bottom of the slip (e.g. brand
   *  name + a short "WEL COME"). Both fall back to blank if empty. */
  footerLine1?: string;
  footerLine2?: string;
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
    `GROSS weight : ${col(kgs(d.grossWeight), kgsCol)} OUT DATE: ${formatDate(d.grossDate)}  OUT TIME: ${d.grossTime}`,
    `TARE  weight : ${col(kgs(d.tareWeight), kgsCol)} IN DATE:  ${formatDate(d.tareDate)}  IN TIME:  ${d.tareTime}`,
    `NET   weight : ${col(kgs(d.netWeight), kgsCol)} CHARGES: Rs. ${d.charges || "0"}`,
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=760, initial-scale=1" />
<title>Invoice  ${esc(d.ticketNo) || "—"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=VT323&display=swap" rel="stylesheet" />
<style>
  ${EMBEDDED_SPACE_MONO_FACE}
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
    tptName: "",
    invoiceNo: "",
    grossWeight: "",
    grossDate: date,
    grossTime: time,
    tareWeight: "",
    tareDate: date,
    tareTime: time,
    netWeight: "",
    charges: "0",
    footerLine1: "",
    footerLine2: "",
  };
}

/**
 * Renders Bill 1 exactly like the reference photo of a dot-matrix
 * tractor-feed slip: perforation holes on both paper edges, centered
 * letter-spaced INVOICE, large RST NO / VEHICLE NO values, medium
 * CUSTOMER / MATERIAL values, dashed rules, big right-aligned
 * GROSS/TARE/NET weights with Date/Time on the first two rows and the
 * spelled-out net weight + "kg" on the NET row, then OPERATOR'S
 * SIGNATURE with signing space and a closing dashed rule.
 */
// Digit-to-word map for the "TWO ZERO NINE FOUR ZERO kg" net-weight
// spell-out on Bill 1 — matches the reference dot-matrix slip.
const _DIGIT_WORDS = [
  "ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE",
  "SIX", "SEVEN", "EIGHT", "NINE",
];
function digitsToWords(n: string): string {
  const raw = (n || "").toString().replace(/[^0-9]/g, "");
  if (!raw) return "";
  return raw.split("").map((d) => _DIGIT_WORDS[Number(d)] || "").join(" ");
}

export function buildBill1HTML(d: Bill1Data): string {
  // Reference layout (dot-matrix tractor-feed paper slip):
  //   - Perforation hole strips down both paper edges
  //   - Centered, letter-spaced INVOICE header
  //   - Info rows: RST NO / CUSTOMER on the left, VEHICLE NO / MATERIAL
  //     on the right. RST + VEHICLE values print LARGE; CUSTOMER +
  //     MATERIAL values print at medium size.
  //   - Dashed rule, then GROSS / TARE / NET rows: small label, LARGE
  //     right-aligned weight value, then "Date:… Time:…" (GROSS + TARE)
  //     or the spelled-out net weight + "kg" (NET row).
  //   - Dashed rule, OPERATOR'S SIGNATURE, blank signing space, and a
  //     closing dashed rule.
  const netWords = digitsToWords(d.netWeight);

  const infoRow = (
    lLabel: string,
    lValue: string,
    lBig: boolean,
    rLabel: string,
    rValue: string,
    rBig: boolean,
  ) => `
<div class="irow">
  <div class="icell"><span class="lbl il1">${lLabel}</span><span class="lbl">:</span><span class="${lBig ? "big" : "val"} iv">${esc(lValue)}</span></div>
  <div class="icell"><span class="lbl il2">${rLabel}</span><span class="lbl">:</span><span class="${rBig ? "big" : "val"} iv">${esc(rValue)}</span></div>
</div>`;

  const infoBlock = `
<div class="info">
  ${infoRow("RST NO", d.rstNo, true, "VEHICLE NO", d.vehicleNo, true)}
  ${infoRow("CUSTOMER", d.partyName || "", false, "MATERIAL", d.material, false)}
</div>`;

  const weighRow = (label: string, value: string, right?: string) => `
<div class="wrow">
  <span class="lbl wlbl">${label}</span>
  <span class="wval">${esc(value)}</span>
  <span class="lbl wright">${right || ""}</span>
</div>`;

  const dt = (date: string, time: string) =>
    `Date:${esc(date)}&nbsp;&nbsp;Time:${esc(time)}`;

  const weighBlock = `
<div class="weigh">
  ${weighRow("GROSS Wt", d.grossWeight, dt(formatDate(d.grossDate), d.grossTime))}
  ${weighRow("TARE Wt", d.tareWeight, dt(formatDate(d.tareDate), d.tareTime))}
  ${weighRow("NET Wt", d.netWeight, netWords ? `${netWords}&nbsp;&nbsp;kg` : "")}
</div>`;

  const footer1 = (d.footerLine1 || "").trim();
  const footer2 = (d.footerLine2 || "").trim();

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=1000, initial-scale=1" />
<title>Invoice  ${esc(d.rstNo) || "—"}</title>
<style>
  ${EMBEDDED_DOT_MATRIX_QUAD_FACE}
  ${EMBEDDED_VT323_FACE}
  ${EMBEDDED_SPACE_MONO_FACE}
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
    /* DotMatrix Quad — the client's exact requested typeface — renders
       every glyph on Bill 1 (labels, data, headings, totals, footer)
       so the receipt reads like a genuine impact-printer slip. VT323,
       Space Mono and Courier stay as safety fallbacks in case the
       embedded face fails to register on a very old PDF renderer.
       NOTE: Quad's advance width is ~1.18em — every column below is
       sized in ch units so labels/values can never overlap. */
    font-family: 'DotMatrix Quad', 'VT323', 'Space Mono', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 400;
    font-size: 13px;
    line-height: 1.25;
    min-width: 1000px;
  }
  /* Tractor-feed perforation holes down both paper edges. position:fixed
     so the strips run the full height of every printed/PDF page. */
  .holes {
    position: fixed;
    top: 0;
    bottom: 0;
    width: 38px;
    background-image: radial-gradient(circle, #3d3d3d 7px, rgba(0,0,0,0) 7.6px);
    background-size: 38px 46px;
    background-position: center 7px;
    background-repeat: repeat-y;
  }
  .holes.left { left: 3px; }
  .holes.right { right: 3px; }
  .slip { max-width: 1000px; margin: 0 auto; padding: 22px 56px 26px; }
  .brand {
    text-align: center;
    font-size: 22px;
    letter-spacing: 10px;
    /* optically re-center against the trailing letter-spacing */
    padding-left: 10px;
    margin: 0 0 20px;
  }
  .lbl { font-size: 13px; font-weight: 400; }
  /* Impact-printed big values — Quad has no bold cut, so a thin side
     shadow fakes the heavier ribbon strike of the reference slip. */
  .big {
    font-size: 26px;
    line-height: 1;
    font-weight: 700;
    letter-spacing: 2px;
    text-shadow: 0.5px 0 #111;
  }
  .val { font-size: 15px; letter-spacing: 1px; }
  .info { margin: 0 0 6px; }
  .irow {
    display: grid;
    /* Right half is wider — vehicle numbers are the longest values. */
    grid-template-columns: 42% 58%;
    column-gap: 24px;
  }
  .icell { display: flex; align-items: baseline; min-height: 40px; }
  /* Fixed ch widths keep the ":" columns aligned across rows. */
  .il1 { width: 9ch; white-space: nowrap; }
  .il2 { width: 11ch; white-space: nowrap; }
  /* Big values sit centered in the rest of their half (like "127" and
     "TG08T 7413" on the reference); medium values hug the colon. */
  .iv.big { flex: 1; text-align: center; white-space: nowrap; }
  .iv.val { margin-left: 14px; white-space: nowrap; }
  hr.rule {
    border: none;
    border-top: 1.6px dashed #333;
    margin: 8px 0;
  }
  .weigh { margin: 6px 0; }
  .wrow {
    display: grid;
    grid-template-columns: 9ch 210px 1fr;
    align-items: baseline;
    column-gap: 10px;
    min-height: 42px;
  }
  .wlbl { white-space: nowrap; }
  .wval {
    font-size: 28px;
    line-height: 1;
    font-weight: 700;
    letter-spacing: 2px;
    text-shadow: 0.5px 0 #111;
    /* Right-aligned so 26690 / 6900 / 19790 line up on the units
       digit exactly like the paper slip. */
    text-align: right;
    white-space: nowrap;
  }
  .wright { padding-left: 24px; white-space: nowrap; }
  .signrow {
    /* Blank space under the label = room for a pen signature, then the
       closing dashed rule prints below it (matches the reference). */
    margin: 10px 0 58px;
    font-size: 13px;
  }
  .footer {
    text-align: center;
    margin-top: 10px;
    letter-spacing: 2px;
  }
  .footer .l1 { font-size: 13px; }
  .footer .l2 { font-size: 12px; margin-top: 2px; letter-spacing: 3px; }
  @media print {
    /* A4 portrait ≈ 794 CSS px — scale everything down so the exact
       same layout fits the PDF page without wrapping. */
    body { min-width: 0; font-size: 11px; }
    .slip { max-width: none; padding: 10mm 10mm 8mm; }
    .brand { font-size: 18px; }
    .big { font-size: 19px; letter-spacing: 1px; }
    .wval { font-size: 22px; }
    .wrow { grid-template-columns: 9ch 160px 1fr; }
    .val { font-size: 13px; }
    .lbl { font-size: 11px; }
  }
</style>
</head>
<body>
  <div class="holes left"></div>
  <div class="holes right"></div>
  <div class="slip">
    <div class="brand">INVOICE</div>
    ${infoBlock}
    <hr class="rule" />
    ${weighBlock}
    <hr class="rule" />
    <div class="signrow">OPERATOR'S SIGNATURE</div>
    <hr class="rule" />
    ${(footer1 || footer2)
      ? `<div class="footer">${footer1 ? `<div class="l1">${esc(footer1)}</div>` : ""}${footer2 ? `<div class="l2">${esc(footer2)}</div>` : ""}</div>`
      : ""}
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
<title>Invoice  ${esc(d.dcNo) || "—"}</title>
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
    /* Clean sans-serif — Verdana on Windows, San Francisco on iOS,
       Roboto on Android. All render this receipt identically because
       the layout is driven by a CSS grid, not by character widths. */
    font-family: 'Verdana', 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
    font-weight: 400;
    font-size: 13px;
    line-height: 1.55;
    color: #111;
    padding: 24px 30px;
    font-variant-numeric: tabular-nums;
  }
  /* Slip fills the padded body content-box exactly, so text-align
     center on the title lands directly over the middle of the
     horizontal rule below (both share the same 100% width). */
  .slip { width: 100%; margin: 0; }
  .title {
    text-align: center;
    font-size: 15px;
    font-weight: 400;
    letter-spacing: 3px;
    margin-bottom: 20px;
  }
  .grid {
    display: grid;
    grid-template-columns: 45% 55%;
    column-gap: 0;
  }
  .col-left { padding-right: 12px; }
  .kv-row {
    display: grid;
    grid-template-columns: 80px 1fr;
    align-items: baseline;
    margin-bottom: 4px;
  }
  .kv-label { color: #222; font-weight: 400; }
  .kv-val { color: #111; font-weight: 500; }
  hr.line {
    border: none;
    border-top: 1px solid #444;
    margin: 14px 0 14px;
  }
  .cm-row {
    display: grid;
    grid-template-columns: 80px auto 1fr;
    column-gap: 6px;
    align-items: baseline;
    margin-bottom: 4px;
  }
  .cm-label { color: #111; font-weight: 500; }
  .cm-sep { color: #111; font-weight: 500; }
  .cm-val { color: #111; font-weight: 500; }
  .wt-row {
    display: grid;
    grid-template-columns: 40px 1fr;
    column-gap: 12px;
    align-items: baseline;
    margin-bottom: 4px;
  }
  .wt-label {
    font-size: 13px;
    color: #222;
    font-weight: 400;
  }
  .wt-value {
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 3px;
    white-space: nowrap;
    color: #111;
    font-variant-numeric: tabular-nums;
  }
  .wt-unit {
    padding-left: 10px;
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 3px;
  }
  @media print {
    body { padding: 8mm 10mm; font-size: 12px; }
    .slip { max-width: none; }
    .title { font-size: 14px; }
    .wt-value, .wt-unit { font-size: 16px; }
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
      `RST No.: ${d.rstNo || "-"}  ${d.vehicleNo ? " " + d.vehicleNo : ""}`,
      d.dcNo ? `DC No.: ${d.dcNo}` : "",
      d.partyName ? `Party: ${d.partyName}` : "",
      `Material: ${d.material || "-"}`,
      d.address ? `Address: ${d.address}` : "",
      "",
      `Gross: ${d.grossWeight || "0"} kg    ${formatDate(d.grossDate)} ${d.grossTime}`,
      `Tare:  ${d.tareWeight || "0"} kg    ${formatDate(d.tareDate)} ${d.tareTime}`,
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
      `Gross: ${d.grossWeight || "0"} Kg    ${formatDate(d.grossDate)} ${d.grossTime}`,
      `Tare:  ${d.tareWeight || "0"} Kg    ${formatDate(d.tareDate)} ${d.tareTime}`,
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
  return "Bill from LoadMaster";
}

/** Party/customer name on a saved bill — used for the PDF file name. */
export function billPartyName(bill: Bill): string {
  if (bill.template === "bill1") return bill.bill1?.partyName || "";
  if (bill.template === "bill2") return bill.bill2?.customer || "";
  return bill.bill3?.client || "";
}

/** Serial/ticket number on a saved bill — used for the PDF file name. */
export function billSerialNo(bill: Bill): string {
  if (bill.template === "bill1") return bill.bill1?.rstNo || bill.id;
  if (bill.template === "bill3") return bill.bill3?.dcNo || bill.id;
  return bill.bill2?.ticketNo || bill.id;
}

/**
 * One-tap WhatsApp share. On native we first generate a PDF and then open
 * the system share sheet (WhatsApp is a top-choice in every device's
 * sheet, so it becomes effectively one tap). On web we open
 * `https://wa.me/?text=` with the summary text, since the browser sheet
 * can't attach a file directly.
 */
export async function shareBillToWhatsApp(
  bill: Bill,
  businessName?: string,
): Promise<void> {
  const summary = buildBillSummary(bill);
  const html = buildBillHTML(bill);
  // Automatic file naming (client request, Oct 2026): business + party
  // + "Bill" + the bill's own serial — never a dummy number.
  const filename = docFileName(
    businessName,
    billPartyName(bill),
    "Bill",
    billSerialNo(bill),
  );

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

  // Native: generate the PDF under its real display name so the shared
  // attachment carries it in WhatsApp/Files, then open the share sheet.
  const uri = await writeNamedPdf(html, filename);
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: filename,
      UTI: "com.adobe.pdf",
    });
  } else {
    // Fallback — deep-link into WhatsApp with just the text summary.
    const waUrl = `whatsapp://send?text=${encodeURIComponent(summary)}`;
    const supported = await Linking.canOpenURL(waUrl);
    if (supported) await Linking.openURL(waUrl);
  }
}
