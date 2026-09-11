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
 * Renders Bill 2 as a print-ready HTML doc.
 *
 * Layout uses a single monospaced `<pre>` block for each section so the
 * columns line up character-by-character exactly like a physical
 * weighbridge / dot-matrix receipt (see reference photo). Values are
 * `padEnd`-ed to fixed widths, and VT323 gives the authentic
 * dot-matrix look.
 */
export function buildBill2HTML(d: Bill2Data): string {
  // Pads / truncates a value so every row has the same column width.
  const col = (v: string, w: number) => {
    const s = (v || "").toString();
    return s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length);
  };

  // ------- TICKET / VEHICLE / CUSTOMER / MATERIAL block -------
  const infoBlock = [
    `RST NO.     : ${col(d.ticketNo, 20)}VEHICLE NO. : ${d.vehicleNo}`,
    `CUSTOMER    : ${col(d.customer, 20)}MATERIAL    : ${d.material}`,
  ].join("\n");

  // ------- Weighbridge block — GROSS / TARE / NET -------
  const weighBlock = [
    `GROSS weight : ${col(d.grossWeight, 8)}Kgs.   OUT DATE: ${col(d.grossDate, 12)}OUT TIME: ${d.grossTime}`,
    `TARE  weight : ${col(d.tareWeight, 8)}Kgs.   IN DATE : ${col(d.tareDate, 12)}IN TIME : ${d.tareTime}`,
    `NET   weight : ${col(d.netWeight, 8)}Kgs.   CHARGES : Rs. ${d.charges}`,
  ].join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=780, initial-scale=1" />
<title>Weighbridge Slip · ${esc(d.ticketNo) || "—"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=VT323&display=swap" rel="stylesheet" />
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
    /* VT323 bitmap font emulates dot-matrix impact printers far better
       than smooth Courier. Falls back to Courier if VT323 fails to load. */
    font-family: 'VT323', 'Courier New', 'Courier', 'Lucida Console', 'Menlo', monospace;
    font-size: 22px;
    line-height: 1.32;
    padding: 30px 40px;
    min-width: 780px;
  }
  .slip { max-width: 780px; margin: 0 auto; }
  .header {
    text-align: center;
    font-size: 30px;
    letter-spacing: 10px;
    margin-bottom: 8px;
  }
  hr.rule {
    border: none;
    border-top: 1px dashed #333;
    margin: 10px 0;
  }
  /* Preserve every space so padded columns line up like on a dot-matrix
     receipt (see reference photo). */
  pre.content {
    font-family: inherit;
    font-size: inherit;
    line-height: inherit;
    margin: 0;
    white-space: pre;
    letter-spacing: 0.5px;
  }
  .sig {
    text-align: left;
    margin-top: 14px;
    font-size: 24px;
    letter-spacing: 2px;
  }
  @media print {
    body { padding: 8mm 10mm; min-width: 0; }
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
