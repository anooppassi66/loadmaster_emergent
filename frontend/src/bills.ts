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
  header: string; // Top-center line, e.g. "HYDERABAD"
  ticketNo: string;
  customer: string;
  vehicleNo: string;
  material: string; // "METREAL" label on the slip
  grossWeight: string; // Kgs (kept as string so leading zeros survive)
  grossDate: string; // DD/MM/YYYY as printed
  grossTime: string; // HH:mm
  tareWeight: string;
  tareDate: string;
  tareTime: string;
  netWeight: string;
  charges: string; // Rs.
  signatureLabel: string; // default "Signature"
  footerNote: string; // default "Weighted on XYZ electronic weighbridge"
};

export type Bill = {
  id: string;
  template: BillTemplateId;
  createdAt: string;
  updatedAt: string;
  // One field per supported template — only the matching one is populated.
  bill2?: Bill2Data;
  // bill1?: Bill1Data;  // future
  // bill3?: Bill3Data;  // future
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
    grossWeight: "",
    grossDate: date,
    grossTime: time,
    tareWeight: "",
    tareDate: date,
    tareTime: time,
    netWeight: "",
    charges: "0",
    signatureLabel: "Operator's Signature",
    // No longer rendered on Bill 2 — kept in the type so older bills keep
    // loading without a migration step.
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
 * Renders Bill 2 as a print-ready HTML doc. Uses a monospaced typeface
 * (`Courier New` → generic monospace fallback) so both the on-screen preview
 * AND the printed PDF share the same dot-matrix / weighbridge look. The
 * layout mirrors the reference photo: centered header, two aligned fields
 * per row, dashed separators, signature + footer note centered at the
 * bottom.
 */
export function buildBill2HTML(d: Bill2Data): string {
  // Everything is rendered inside a fixed-column pre-like grid so the
  // manual values line up cleanly regardless of length. The two "columns"
  // are pinned via a CSS grid — matches the reference far better than a
  // pre with spaces would on different browsers.
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=720, initial-scale=1" />
<title>Weighbridge Slip · ${esc(d.ticketNo) || "—"}</title>
<style>
  /*
   * VT323 is a true bitmap / dot-matrix web font that emulates the look of
   * a weighbridge or dot-matrix impact printer far better than smooth
   * Courier. Loaded from Google Fonts at render-time; on cold offline
   * builds the browser falls back to a Courier stack so we still keep a
   * monospaced grid.
   */
  @import url('https://fonts.googleapis.com/css2?family=VT323&display=swap');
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
    font-family: 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    /* VT323 renders narrower than Courier — 22px keeps the physical size
       comparable to the reference receipt. */
    font-size: 22px;
    line-height: 1.35;
    letter-spacing: 1.2px;
    padding: 28px 34px;
    /* Keep the two-column weighbridge layout intact even inside a narrow
       preview iframe — horizontal scroll is better than character wrap. */
    min-width: 720px;
  }
  .slip { max-width: 720px; margin: 0 auto; }
  .header {
    text-align: center;
    font-weight: 400;
    letter-spacing: 8px;
    font-size: 28px;
    margin-bottom: 6px;
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    column-gap: 24px;
    margin-bottom: 4px;
  }
  .field { display: flex; align-items: baseline; }
  .field .lbl {
    text-transform: uppercase;
    min-width: 130px;
    display: inline-block;
  }
  .field .sep { padding: 0 6px; }
  .field .val {
    /* Same VT323 stack — keep weight regular so the dot-matrix character
       shows through instead of falling back to bold Courier. */
    font-family: 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 400;
    letter-spacing: 1.2px;
    word-break: break-word;
  }
  .rule {
    border: none;
    border-top: 1px dashed #333;
    margin: 10px 0 12px;
  }
  .weigh {
    display: grid;
    grid-template-columns: 1.35fr 1fr 1fr;
    column-gap: 18px;
    row-gap: 6px;
  }
  .weigh .cell {
    white-space: nowrap;
    font-family: 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 400;
  }
  .weigh .cell .val {
    font-family: 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-weight: 400;
  }
  .weigh .unit { padding-left: 6px; }
  .footer {
    /* Left-aligned per requirement — signature sits on the left. */
    text-align: left;
    margin-top: 14px;
  }
  .sig {
    font-weight: 400;
    letter-spacing: 2px;
    font-size: 24px;
  }
  .note { margin-top: 2px; }
  @media print {
    body { padding: 10mm 12mm; }
    .slip { max-width: none; }
  }
</style>
</head>
<body>
  <div class="slip">
    <div class="header">${esc(d.header)}</div>
    <hr class="rule" />

    <div class="row">
      <div class="field">
        <span class="lbl">RST NO.</span><span class="sep">:</span>
        <span class="val">${esc(d.ticketNo)}</span>
      </div>
      <div class="field">
        <span class="lbl">VEHICLE NO.</span><span class="sep">:</span>
        <span class="val">${esc(d.vehicleNo)}</span>
      </div>
    </div>
    <div class="row">
      <div class="field">
        <span class="lbl">CUSTOMER</span><span class="sep">:</span>
        <span class="val">${esc(d.customer)}</span>
      </div>
      <div class="field">
        <span class="lbl">MATERIAL</span><span class="sep">:</span>
        <span class="val">${esc(d.material)}</span>
      </div>
    </div>

    <hr class="rule" />

    <div class="weigh">
      <div class="cell"><span class="lbl">GROSS weight</span> : <span class="val">${esc(d.grossWeight)}</span><span class="unit">Kgs.</span></div>
      <div class="cell">OUT DATE: <span class="val">${esc(d.grossDate)}</span></div>
      <div class="cell">OUT TIME: <span class="val">${esc(d.grossTime)}</span></div>

      <div class="cell"><span class="lbl">TARE&nbsp; weight</span> : <span class="val">${esc(d.tareWeight)}</span><span class="unit">Kgs.</span></div>
      <div class="cell">IN DATE: <span class="val">${esc(d.tareDate)}</span></div>
      <div class="cell">IN TIME: <span class="val">${esc(d.tareTime)}</span></div>

      <div class="cell"><span class="lbl">NET&nbsp;&nbsp; weight</span> : <span class="val">${esc(d.netWeight)}</span><span class="unit">Kgs.</span></div>
      <div class="cell" style="grid-column: 2 / span 2;">CHARGES: <span class="val">Rs. ${esc(d.charges)}</span></div>
    </div>

    <hr class="rule" />

    <div class="footer">
      <div class="sig">${esc(d.signatureLabel)}</div>
    </div>
  </div>
</body>
</html>`;
}

/** Convenience — picks the correct HTML builder for a saved bill. */
export function buildBillHTML(bill: Bill): string {
  if (bill.template === "bill2" && bill.bill2) return buildBill2HTML(bill.bill2);
  // Fallback placeholder — bill1 / bill3 not yet implemented.
  return `<!DOCTYPE html><html><body style="font-family:monospace;padding:24px">
    <h3>Template not implemented yet</h3>
    <p>Only Bill 2 is currently supported for print/preview.</p>
  </body></html>`;
}

// ---------------- Sharing helpers ----------------

/** Compact plain-text summary used as the WhatsApp message body. */
export function buildBillSummary(bill: Bill): string {
  if (bill.template === "bill2" && bill.bill2) {
    const d = bill.bill2;
    const lines = [
      `*${d.header || "Invoice"}*`,
      "",
      `RST No.: ${d.ticketNo || "-"}`,
      `Vehicle No.: ${d.vehicleNo || "-"}`,
      `Customer: ${d.customer || "-"}`,
      `Material: ${d.material || "-"}`,
      "",
      `Gross: ${d.grossWeight || "0"} Kgs  ·  OUT ${d.grossDate} ${d.grossTime}`,
      `Tare:  ${d.tareWeight || "0"} Kgs  ·  IN  ${d.tareDate} ${d.tareTime}`,
      `Net:   ${d.netWeight || "0"} Kgs`,
      `Charges: Rs. ${d.charges || "0"}`,
    ];
    return lines.join("\n");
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
