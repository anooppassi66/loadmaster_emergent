import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { formatDate as fmtDateStd } from "../src/dateFormat";
import { useCallback, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing, input } from "../src/theme";
import { useToast } from "../src/Toast";
import { useSyncedLoader } from "../src/sync";
import {
  CREDIT_REASONS,
  cacheGstLock,
  formatCurrency,
  formatDate,
  getMyAdminScope,
  listCreditNotes,
  listQuotes,
} from "../src/store";
import type { CreditNote, QuoteRecord } from "../src/types";
import { CreditNotesSheet } from "../src/CreditNotesSheet";
import { useAuth } from "../src/auth";
import { apiGetBusinessSettings, apiSetGstLock } from "../src/api";
import { ownerBrandName } from "../src/bizDetails";
import { ActionSheet } from "../src/ActionSheet";
import { buildGstr1, missingHsnCount } from "../src/gstr1";
import {
  buildQuoteHTML,
  buildQuoteSummary,
  docFileName,
  sharePdf,
  shareToWhatsApp,
} from "../src/pdf";

/**
 * GST Statement — Zoho Books-style read-only accounting view over the
 * EXISTING invoices (documentType === "invoice"). Purely a report: the
 * quote/invoice creation workflow is untouched.
 *
 *   Period picker (month / last-3-months / FY) + search →
 *   green summary card (Taxable  CGST  SGST  IGST  Grand Total) →
 *   invoice list → tap for the full GST breakdown → PDF / Share / Excel.
 */

type Period =
  | { kind: "month"; key: string } // key = "YYYY-MM"
  | { kind: "last3" }
  | { kind: "fy" };

const nowMonthKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
};

/** Inclusive [start, end] YYYY-MM-DD range + display label. */
function periodRange(p: Period): { start: string; end: string; label: string } {
  if (p.kind === "month") {
    const [y, m] = p.key.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    return {
      start: `${p.key}-01`,
      end: `${p.key}-${String(last).padStart(2, "0")}`,
      label: monthLabel(p.key),
    };
  }
  if (p.kind === "last3") {
    const mk = nowMonthKey();
    const startKey = shiftMonth(mk, -2);
    const [y, m] = mk.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    return {
      start: `${startKey}-01`,
      end: `${mk}-${String(last).padStart(2, "0")}`,
      label: `${monthLabel(startKey)} – ${monthLabel(mk)}`,
    };
  }
  // Indian FY: Apr 1 → Mar 31
  const d = new Date();
  const fyStartYear = d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1;
  return {
    start: `${fyStartYear}-04-01`,
    end: `${fyStartYear + 1}-03-31`,
    label: `FY ${fyStartYear}–${String(fyStartYear + 1).slice(2)}`,
  };
}

/** Card display number: strip excess leading zeros so it always fits
 *  on one line — "INV-000020" shows as "INV-020" (minimum 3 digits;
 *  the legal full number stays on the PDF and detail sheet). */
const displayInvNo = (n: string) =>
  n.replace(
    /^([A-Za-z]+-?)0*(\d+)$/,
    (_, prefix: string, digits: string) => prefix + digits.padStart(3, "0"),
  );

export default function GstStatementScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [items, setItems] = useState<QuoteRecord[]>([]);
  const params = useLocalSearchParams<{ month?: string }>();
  const [period, setPeriod] = useState<Period>({
    kind: "month",
    key: /^\d{4}-\d{2}$/.test(params.month || "") ? params.month! : nowMonthKey(),
  });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<QuoteRecord | null>(null);
  const [exporting, setExporting] = useState(false);
  const [cns, setCns] = useState<CreditNote[]>([]);
  const [cnInvoice, setCnInvoice] = useState<QuoteRecord | null>(null);
  const { user: me } = useAuth();
  // GST filing lock ("YYYY-MM" inclusive, "" = open).
  const [gstLock, setGstLock] = useState("");
  const [exportSheet, setExportSheet] = useState(false);
  const [periodSheet, setPeriodSheet] = useState(false);
  const [showRates, setShowRates] = useState(false);
  const [lockHistory, setLockHistory] = useState<{ from: string; to: string; reason?: string; byName?: string; at: string }[]>([]);
  const [lockSheet, setLockSheet] = useState(false);
  const [lockPick, setLockPick] = useState("");
  const [lockReason, setLockReason] = useState("");
  const isOwner = me?.role === "admin" || me?.role === "super_admin";
  const lockMonths = useMemo(() => {
    const out: string[] = [];
    const d = new Date();
    for (let i = 1; i <= 12; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`);
    }
    return out;
  }, []);
  const saveLock = async () => {
    const unlocking = !!gstLock && (!lockPick || lockPick < gstLock);
    if (unlocking && !lockReason.trim()) {
      toast.show("Enter a reason to unlock a filed month", "error");
      setTimeout(() => setLockSheet(true), 80);
      return;
    }
    try {
      const s = await apiSetGstLock(lockPick, lockReason.trim(), await getMyAdminScope());
      setGstLock(s.gstLockedUntil || "");
      cacheGstLock(s.gstLockedUntil || "");
      setLockHistory((s.gstLockHistory || []).slice().reverse());
      toast.success(lockPick ? `GST locked up to ${monthLabel(lockPick)}` : "GST lock removed");
    } catch (e: any) {
      toast.show(e?.message || "Couldn't update the lock (needs internet)", "error");
    }
  };
  const [biz, setBiz] = useState({
    name: "",
    address: "",
    gstin: "",
    phone: "",
    email: "",
    logo: undefined as string | undefined,
    signature: undefined as string | undefined,
  });

  const load = useCallback(async () => {
    setItems(await listQuotes({ includeVoid: true }));
    setCns(await listCreditNotes());
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      const lock = (s as any).gstLockedUntil || "";
      cacheGstLock(lock);
      setGstLock(lock);
      setLockHistory(((s as any).gstLockHistory || []).slice().reverse());
      const brand = await ownerBrandName(s.businessName);
      setBiz((b) => ({
        name: brand || b.name,
        address: s.address || "",
        gstin: s.gstin || "",
        phone: s.phone || "",
        email: s.email || "",
        logo: s.pdfLogo || s.logo || b.logo,
        signature: s.signature || undefined,
      }));
    } catch {
      /* offline — defaults stay */
    }
  }, []);
  useSyncedLoader(load);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const range = useMemo(() => periodRange(period), [period]);

  const invoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((it) => it.documentType === "invoice" && !it.billOfSupply)
      .filter((it) => {
        const d = (it.date || "").slice(0, 10);
        return d >= range.start && d <= range.end;
      })
      .filter(
        (it) =>
          !q ||
          it.number.toLowerCase().includes(q) ||
          it.billToName.toLowerCase().includes(q) ||
          (it.billToGstin || "").toLowerCase().includes(q),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
      // VOID invoices stay in the register (no gap in the number series)
      // but carry zero value so they never add to taxable / GST totals.
      .map((it) =>
        it.voided
          ? {
              ...it,
              billToName: `[VOID] ${it.billToName}`,
              subTotal: 0,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 0,
              total: 0,
              items: it.items.map((x) => ({ ...x, qty: 0 })),
            }
          : it,
      );
  }, [items, range, query]);

  const summary = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let igstTaxable = 0;
    let grand = 0;
    const customers = new Set<string>();
    for (const it of invoices) {
      if (it.voided) continue;
      taxable += it.subTotal || 0;
      cgst += it.cgstAmount || 0;
      sgst += it.sgstAmount || 0;
      igst += it.igstAmount || 0;
      if (it.igstAmount) igstTaxable += it.subTotal || 0;
      grand += it.total || 0;
      customers.add(it.customerId || it.billToName);
    }
    return { taxable, cgst, sgst, igst, igstTaxable, grand, count: invoices.filter((x) => !x.voided).length, customers: customers.size };
  }, [invoices]);

  // Each rate is worked out over its own sales (intra-state vs inter-state).
  const localTaxable = summary.taxable - summary.igstTaxable;
  const effIgstPct = summary.igstTaxable > 0 ? (summary.igst / summary.igstTaxable) * 100 : 0;
  const effCgstPct = localTaxable > 0 ? (summary.cgst / localTaxable) * 100 : 0;
  const effSgstPct = localTaxable > 0 ? (summary.sgst / localTaxable) * 100 : 0;
  const fmtPct = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));
  const totalGst = summary.cgst + summary.sgst + summary.igst;
  // Rate-wise breakup — each invoice grouped by its effective GST rate.
  const rateRows = useMemo(() => {
    const m = new Map<number, { taxable: number; gst: number }>();
    for (const it of invoices) {
      if (it.voided || !it.subTotal) continue;
      const g = (it.cgstAmount || 0) + (it.sgstAmount || 0) + (it.igstAmount || 0);
      const rate = Math.round((g / it.subTotal) * 1000) / 10;
      const r = m.get(rate) || { taxable: 0, gst: 0 };
      r.taxable += it.subTotal;
      r.gst += g;
      m.set(rate, r);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [invoices]);

  /** GST credit notes in the period (by CN date) — GSTR-1 CDNR when the
   *  customer has a GSTIN, CDNUR otherwise. Cancelled CNs are excluded. */
  const creditNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const liveInv = new Set(items.filter((it) => !it.voided).map((it) => it.id));
    return cns
      .filter((c) => !c.billOfSupply && liveInv.has(c.invoiceId) && c.date >= range.start && c.date <= range.end)
      .filter(
        (c) =>
          !q ||
          c.number.toLowerCase().includes(q) ||
          c.invoiceNumber.toLowerCase().includes(q) ||
          c.billToName.toLowerCase().includes(q) ||
          (c.billToGstin || "").toLowerCase().includes(q),
      )
      .map((c) => ({ ...c, section: c.billToGstin ? "CDNR" : "CDNUR" }))
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  }, [cns, range, query, items]);

  const cnSum = useMemo(() => {
    const s = { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0, cdnr: 0, cdnur: 0 };
    for (const c of creditNotes) {
      s.taxable += c.subTotal || 0;
      s.cgst += c.cgstAmount || 0;
      s.sgst += c.sgstAmount || 0;
      s.igst += c.igstAmount || 0;
      s.total += c.total || 0;
      if (c.section === "CDNR") s.cdnr++;
      else s.cdnur++;
    }
    return s;
  }, [creditNotes]);
  const net = {
    taxable: summary.taxable - cnSum.taxable,
    cgst: summary.cgst - cnSum.cgst,
    sgst: summary.sgst - cnSum.sgst,
    igst: summary.igst - cnSum.igst,
    grand: summary.grand - cnSum.total,
  };

  // ---------- Exports ----------

  const buildStatementHTML = () => {
    const rows = invoices
      .map(
        (it, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${it.number}</td>
          <td>${formatDate(it.date)}</td>
          <td>${it.billToName}${it.billToGstin ? `<div class="gstin">${it.billToGstin}</div>` : ""}</td>
          <td class="r">${formatCurrency(it.subTotal)}</td>
          <td class="r">${formatCurrency(it.cgstAmount)}</td>
          <td class="r">${formatCurrency(it.sgstAmount)}</td>
          <td class="r">${formatCurrency(it.igstAmount || 0)}</td>
          <td class="r strong">${formatCurrency(it.total)}</td>
        </tr>`,
      )
      .join("");
    return `<!doctype html><html><head><meta charset="utf-8"/><style>
      body{font-family:-apple-system,Arial,sans-serif;color:#0F172A;margin:24px;font-size:12px}
      h1{font-size:18px;margin:0}
      .sub{color:#64748B;margin-top:2px}
      .summary{margin:16px 0;border:1px solid #BBF7D0;background:#F0FDF4;border-radius:10px;padding:14px;display:flex;flex-wrap:wrap;gap:12px}
      .cell{min-width:130px}
      .lbl{font-size:10px;font-weight:800;color:#166534;letter-spacing:.5px;text-transform:uppercase}
      .val{font-size:15px;font-weight:800;margin-top:2px}
      .grand .val{color:#16A34A;font-size:17px}
      table{width:100%;border-collapse:collapse;margin-top:8px}
      th{background:#F1F5F9;text-align:left;font-size:10px;letter-spacing:.4px;text-transform:uppercase;color:#475569;padding:8px}
      td{padding:8px;border-bottom:1px solid #E2E8F0;vertical-align:top}
      .r{text-align:right}
      .gstin{font-size:10px;color:#64748B}
      .strong{font-weight:800}
      tfoot td{font-weight:800;border-top:2px solid #0F172A;border-bottom:none}
    </style></head><body>
      <h1>${biz.name} — GST Statement</h1>
      <div class="sub">Period: ${range.label}  GSTIN: ${biz.gstin}  Generated ${formatDate(new Date().toISOString())}</div>
      <div class="summary">
        <div class="cell"><div class="lbl">Taxable Amount</div><div class="val">${formatCurrency(summary.taxable)}</div></div>
        <div class="cell"><div class="lbl">CGST ${fmtPct(effCgstPct)}%</div><div class="val">${formatCurrency(summary.cgst)}</div></div>
        <div class="cell"><div class="lbl">SGST ${fmtPct(effSgstPct)}%</div><div class="val">${formatCurrency(summary.sgst)}</div></div>
        <div class="cell"><div class="lbl">IGST ${fmtPct(effIgstPct)}%</div><div class="val">${formatCurrency(summary.igst)}</div></div>
        <div class="cell grand"><div class="lbl">Grand Total</div><div class="val">${formatCurrency(summary.grand)}</div></div>
        <div class="cell"><div class="lbl">Invoices</div><div class="val">${summary.count}  ${summary.customers} customers</div></div>
      </div>
      <table>
        <thead><tr><th>#</th><th>Invoice No</th><th>Date</th><th>Customer / GSTIN</th><th class="r">Taxable</th><th class="r">CGST</th><th class="r">SGST</th><th class="r">IGST</th><th class="r">Total</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9" style="text-align:center;color:#94A3B8">No invoices in this period</td></tr>`}</tbody>
        <tfoot><tr><td colspan="4">Total</td><td class="r">${formatCurrency(summary.taxable)}</td><td class="r">${formatCurrency(summary.cgst)}</td><td class="r">${formatCurrency(summary.sgst)}</td><td class="r">${formatCurrency(summary.igst)}</td><td class="r">${formatCurrency(summary.grand)}</td></tr></tfoot>
      </table>
      ${creditNotes.length ? `
      <h2 style="font-size:14px;margin:22px 0 4px">Credit Notes (CDNR ${cnSum.cdnr} · CDNUR ${cnSum.cdnur})</h2>
      <table>
        <thead><tr><th>#</th><th>CN No</th><th>Date</th><th>Type</th><th>Against Invoice</th><th>Customer / GSTIN</th><th class="r">Taxable</th><th class="r">CGST</th><th class="r">SGST</th><th class="r">IGST</th><th class="r">Total</th></tr></thead>
        <tbody>${creditNotes.map((c, i) => `<tr><td>${i + 1}</td><td>${c.number}</td><td>${formatDate(c.date)}</td><td>${c.section}</td><td>${c.invoiceNumber}${c.invoiceDate ? `<div class="gstin">${formatDate(c.invoiceDate)}</div>` : ""}</td><td>${c.billToName}${c.billToGstin ? `<div class="gstin">${c.billToGstin}</div>` : ""}<div class="gstin">${CREDIT_REASONS[c.reason]}</div></td><td class="r">−${formatCurrency(c.subTotal)}</td><td class="r">−${formatCurrency(c.cgstAmount)}</td><td class="r">−${formatCurrency(c.sgstAmount)}</td><td class="r">−${formatCurrency(c.igstAmount || 0)}</td><td class="r strong">−${formatCurrency(c.total)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><td colspan="6">Total Credit Notes</td><td class="r">−${formatCurrency(cnSum.taxable)}</td><td class="r">−${formatCurrency(cnSum.cgst)}</td><td class="r">−${formatCurrency(cnSum.sgst)}</td><td class="r">−${formatCurrency(cnSum.igst)}</td><td class="r">−${formatCurrency(cnSum.total)}</td></tr>
        <tr><td colspan="6">Net (Invoices − Credit Notes)</td><td class="r">${formatCurrency(net.taxable)}</td><td class="r">${formatCurrency(net.cgst)}</td><td class="r">${formatCurrency(net.sgst)}</td><td class="r">${formatCurrency(net.igst)}</td><td class="r">${formatCurrency(net.grand)}</td></tr></tfoot>
      </table>` : ""}
    </body></html>`;
  };

  // Automatic file naming (client request, Oct 2026): business name +
  // doc type + period label, sanitized. Base name (no extension) so the
  // CSV export below can reuse it.
  const statementName = () =>
    docFileName(biz.name, "GST-Statement", range.label).replace(/\.pdf$/, "");

  const exportPdf = async () => {
    setExporting(true);
    try {
      await sharePdf(buildStatementHTML(), `${statementName()}.pdf`);
    } catch (e: any) {
      toast.show(e?.message || "Could not export PDF", "error");
    } finally {
      setExporting(false);
    }
  };

  const shareStatement = async () => {
    setExporting(true);
    try {
      const text =
        `GST Statement  ${biz.name}  ${range.label}\n` +
        `Taxable ${formatCurrency(summary.taxable)}  CGST ${formatCurrency(summary.cgst)}  SGST ${formatCurrency(summary.sgst)}${summary.igst ? `  IGST ${formatCurrency(summary.igst)}` : ""}\n` +
        `Grand Total ${formatCurrency(summary.grand)} (${summary.count} invoices)` +
        (creditNotes.length
          ? `\nCredit Notes −${formatCurrency(cnSum.total)} (${creditNotes.length})\nNet ${formatCurrency(net.grand)}`
          : "");
      await shareToWhatsApp({
        html: buildStatementHTML(),
        summary: text,
        filename: `${statementName()}.pdf`,
      });
    } catch (e: any) {
      toast.show(e?.message || "Could not share", "error");
    } finally {
      setExporting(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [
        ["Invoice No", "Date", "Customer", "GSTIN", "Taxable", "CGST %", "CGST", "SGST %", "SGST", "IGST", "Grand Total"].join(","),
        ...invoices.map((it) =>
          [
            it.number,
            formatDate(it.date),
            esc(it.billToName),
            it.billToGstin || "",
            (it.subTotal || 0).toFixed(2),
            fmtPct(effCgstPct),
            (it.cgstAmount || 0).toFixed(2),
            fmtPct(effSgstPct),
            (it.sgstAmount || 0).toFixed(2),
            (it.igstAmount || 0).toFixed(2),
            (it.total || 0).toFixed(2),
          ].join(","),
        ),
        ["TOTAL", "", "", "", summary.taxable.toFixed(2), "", summary.cgst.toFixed(2), "", summary.sgst.toFixed(2), summary.igst.toFixed(2), summary.grand.toFixed(2)].join(","),
        ...(creditNotes.length
          ? [
              "",
              ["Credit Note No", "Date", "Customer", "GSTIN", "Taxable", "Type", "CGST", "Against Invoice", "SGST", "IGST", "Total"].join(","),
              ...creditNotes.map((c) =>
                [c.number, formatDate(c.date), esc(c.billToName), c.billToGstin || "", (-c.subTotal).toFixed(2), c.section, (-c.cgstAmount).toFixed(2), c.invoiceNumber, (-c.sgstAmount).toFixed(2), (-(c.igstAmount || 0)).toFixed(2), (-c.total).toFixed(2)].join(","),
              ),
              ["NET", "", "", "", net.taxable.toFixed(2), "", net.cgst.toFixed(2), "", net.sgst.toFixed(2), net.igst.toFixed(2), net.grand.toFixed(2)].join(","),
            ]
          : []),
      ].join("\n");
      const filename = `${statementName()}.csv`;
      if (Platform.OS === "web") {
        const blob = new Blob([lines], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const FileSystem = await import("expo-file-system/legacy");
        const Sharing = await import("expo-sharing");
        const uri = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, lines, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, {
            mimeType: "text/csv",
            dialogTitle: filename,
          });
        }
      }
      toast.show("Excel (CSV) exported", "success");
    } catch (e: any) {
      toast.show(e?.message || "Could not export CSV", "error");
    } finally {
      setExporting(false);
    }
  };

  // ---------- GSTR-1 JSON (GST portal upload) ----------
  const exportGstr1 = async () => {
    if (period.kind !== "month") {
      toast.show("GSTR-1 is filed month-wise. Pick a single month first.", "error");
      return;
    }
    if (!/^[0-9]{2}[0-9A-Z]{13}$/.test((biz.gstin || "").trim().toUpperCase())) {
      toast.show("Add your business GSTIN in Settings to create GSTR-1.", "error");
      return;
    }
    setExporting(true);
    try {
      const monthInv = items.filter(
        (it) => it.documentType === "invoice" && (it.date || "").slice(0, 10) >= range.start && (it.date || "").slice(0, 10) <= range.end,
      );
      const taxInv = monthInv.filter((it) => !it.billOfSupply);
      const json = buildGstr1({
        gstin: biz.gstin,
        month: period.key,
        invoices: taxInv,
        billsOfSupply: monthInv.filter((it) => it.billOfSupply),
        creditNotes: creditNotes,
      });
      const text = JSON.stringify(json);
      const [y, m] = period.key.split("-");
      const filename = `GSTR1_${biz.gstin.trim().toUpperCase()}_${m}${y}.json`;
      if (Platform.OS === "web") {
        const blob = new Blob([text], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const FileSystem = await import("expo-file-system/legacy");
        const Sharing = await import("expo-sharing");
        const uri = `${FileSystem.cacheDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: "application/json", dialogTitle: filename });
        }
      }
      const noHsn = missingHsnCount(taxInv);
      toast.show(
        noHsn
          ? `GSTR-1 file ready. ${noHsn} invoice${noHsn === 1 ? " has" : "s have"} items without HSN — fix before upload.`
          : "GSTR-1 file ready — upload it on the GST portal.",
        noHsn ? "error" : "success",
      );
    } catch (e: any) {
      toast.show(e?.message || "Could not create GSTR-1 file", "error");
    } finally {
      setExporting(false);
    }
  };

  // ---------- Single-invoice detail ----------

  const buildInvoiceInput = (rec: QuoteRecord) => ({
    documentType: rec.documentType,
    quoteNumber: rec.number,
    quoteDate: rec.date,
    poNumber: rec.poNumber || undefined,
    dueDate: rec.dueDate || undefined,
    business: biz,
    billTo: { name: rec.billToLegalName || rec.billToName, gstin: rec.billToGstin || undefined },
    placeOfSupply: rec.placeOfSupply,
    items: rec.items.map((it) => ({
      name: it.name,
      description: it.description,
      hsn: it.hsn,
      qty: it.qty,
      rate: it.rate,
      cgstPct: it.cgstPct,
      sgstPct: it.sgstPct,
      igstPct: it.igstPct,
    })),
    notes: rec.notes,
  });

  const openInvoicePdf = async (rec: QuoteRecord) => {
    try {
      await sharePdf(
        buildQuoteHTML(buildInvoiceInput(rec)),
        docFileName(biz.name, rec.billToName, "GST-Invoice", rec.number),
      );
    } catch (e: any) {
      toast.show(e?.message || "Failed to open PDF", "error");
    }
  };

  const shareInvoiceWa = async (rec: QuoteRecord) => {
    try {
      const inp = buildInvoiceInput(rec);
      await shareToWhatsApp({
        html: buildQuoteHTML(inp),
        summary: buildQuoteSummary(inp),
        filename: docFileName(biz.name, rec.billToName, "GST-Invoice", rec.number),
      });
    } catch (e: any) {
      toast.show(e?.message || "Failed to share", "error");
    }
  };

  // ---------- Render ----------

  const chips: { key: string; label: string; active: boolean; onPress: () => void }[] = [
    {
      key: "this",
      label: "This Month",
      active: period.kind === "month" && period.key === nowMonthKey(),
      onPress: () => setPeriod({ kind: "month", key: nowMonthKey() }),
    },
    {
      key: "last",
      label: "Last Month",
      active: period.kind === "month" && period.key === shiftMonth(nowMonthKey(), -1),
      onPress: () => setPeriod({ kind: "month", key: shiftMonth(nowMonthKey(), -1) }),
    },
    {
      key: "last3",
      label: "Last 3 Months",
      active: period.kind === "last3",
      onPress: () => setPeriod({ kind: "last3" }),
    },
    {
      key: "fy",
      label: "This FY",
      active: period.kind === "fy",
      onPress: () => setPeriod({ kind: "fy" }),
    },
  ];

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <ScreenHeader
        title="GST Report"
        subtitle="Sales GST summary & invoices"
        right={
          <Pressable
            testID="gst-export-btn"
            onPress={() => setExportSheet(true)}
            disabled={exporting}
            hitSlop={8}
            style={styles.headerIconBtn}
            accessibilityLabel="Export GST report"
          >
            <Ionicons name="download-outline" size={20} color="#FFFFFF" />
          </Pressable>
        }
      />

      {/* Period picker */}
      <View style={styles.periodRow}>
        {period.kind === "month" ? (
          <Pressable
            testID="gst-period-prev"
            hitSlop={10}
            onPress={() => setPeriod({ kind: "month", key: shiftMonth(period.key, -1) })}
            style={styles.periodArrow}
          >
            <Ionicons name="chevron-back" size={20} color={colors.brandPrimary} />
          </Pressable>
        ) : (
          <View style={styles.periodArrow} />
        )}
        <Pressable
          testID="gst-period-picker"
          onPress={() => setPeriodSheet(true)}
          hitSlop={6}
          style={styles.periodPick}
        >
          <Text style={styles.periodLabel} testID="gst-period-label">
            {range.label}
          </Text>
          <Ionicons name="chevron-down" size={16} color={colors.onSurface} />
        </Pressable>
        {period.kind === "month" ? (
          <Pressable
            testID="gst-period-next"
            hitSlop={10}
            onPress={() => setPeriod({ kind: "month", key: shiftMonth(period.key, 1) })}
            style={styles.periodArrow}
          >
            <Ionicons name="chevron-forward" size={20} color={colors.brandPrimary} />
          </Pressable>
        ) : (
          <View style={styles.periodArrow} />
        )}
      </View>
      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: spacing.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Summary card — Zoho-style green block */}
        <View style={styles.summaryCard} testID="gst-summary">
          <View style={styles.grandRow}>
            <Text style={styles.summaryTitle}>Total GST</Text>
            <Text style={styles.grandSub}>
              {summary.count} invoice{summary.count === 1 ? "" : "s"} · {summary.customers} customer{summary.customers === 1 ? "" : "s"}
            </Text>
          </View>
          <Text testID="gst-total-gst" style={styles.grandVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {formatCurrency(totalGst)}
          </Text>
          <View style={styles.summaryGrid}>
            {[
              { k: "taxable", l: "Taxable", v: summary.taxable, show: true },
              { k: "cgst", l: "CGST", v: summary.cgst, show: summary.cgst > 0 || summary.igst === 0 },
              { k: "sgst", l: "SGST", v: summary.sgst, show: summary.sgst > 0 || summary.igst === 0 },
              { k: "igst", l: "IGST", v: summary.igst, show: summary.igst > 0 },
            ]
              .filter((c) => c.show)
              .map((c) => (
                <View key={c.k} style={styles.summaryCell} testID={`gst-sum-${c.k}`}>
                  <Text style={styles.summaryLbl}>{c.l}</Text>
                  <Text style={styles.summaryVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                    {formatCurrency(c.v)}
                  </Text>
                </View>
              ))}
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.grandRow}>
            <Text style={styles.summaryLbl}>Invoice value (incl. GST)</Text>
            <Text testID="gst-grand-total" style={styles.invValue} numberOfLines={1}>
              {formatCurrency(summary.grand)}
            </Text>
          </View>
          {rateRows.length ? (
            <>
              <Pressable
                testID="gst-rate-toggle"
                onPress={() => setShowRates(!showRates)}
                hitSlop={6}
                style={styles.rateToggle}
              >
                <Text style={styles.rateToggleText}>Rate-wise breakup</Text>
                <Ionicons name={showRates ? "chevron-up" : "chevron-down"} size={14} color={colors.brandPrimary} />
              </Pressable>
              {showRates
                ? rateRows.map(([rate, r]) => (
                    <View key={rate} style={styles.rateRow} testID={`gst-rate-${rate}`}>
                      <Text style={styles.rateLbl}>GST {fmtPct(rate)}%</Text>
                      <Text style={styles.rateVal}>
                        {formatCurrency(r.taxable)} → {formatCurrency(r.gst)}
                      </Text>
                    </View>
                  ))
                : null}
            </>
          ) : null}
        </View>

        {/* GST filing lock */}
        <Pressable
          testID="gst-lock-bar"
          disabled={!isOwner}
          onPress={() => {
            setLockPick(gstLock || lockMonths[0]);
            setLockReason("");
            setLockSheet(true);
          }}
          style={styles.lockBar}
        >
          <Ionicons name={gstLock ? "lock-closed" : "lock-open-outline"} size={18} color={gstLock ? colors.success : colors.muted} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.lockBarText} testID="gst-lock-status">
              {gstLock ? `Locked up to ${monthLabel(gstLock)}` : "Not locked"}
            </Text>
            <Text style={styles.lockBarHint} numberOfLines={2}>
              {gstLock
                ? "Bills in locked months can't be changed."
                : "Lock after filing GSTR-1 so old bills can't change."}
            </Text>
          </View>
          {isOwner ? (
            <View style={styles.lockBtn}>
              <Text style={styles.lockBarBtn}>{gstLock ? "Change" : "Lock Month"}</Text>
            </View>
          ) : null}
        </Pressable>

        {/* Credit Notes (GSTR-1 CDNR / CDNUR) */}
        {creditNotes.length ? (
          <View style={styles.cnBlock} testID="gst-cn-section">
            <View style={styles.listTitleRow}>
              <Ionicons name="remove-circle" size={20} color={colors.error} />
              <Text style={styles.listTitle}>Credit Notes in this Period</Text>
            </View>
            <View style={styles.cnSummary}>
              <Text style={styles.cnSumText}>
                CDNR {cnSum.cdnr} · CDNUR {cnSum.cdnur} · Taxable −{formatCurrency(cnSum.taxable)} · GST −{formatCurrency(cnSum.cgst + cnSum.sgst + cnSum.igst)}
              </Text>
              <View style={styles.cnNetRow}>
                <Text style={styles.cnNetLbl}>NET AFTER CREDIT NOTES</Text>
                <Text style={styles.cnNetVal} testID="gst-cn-net">{formatCurrency(net.grand)}</Text>
              </View>
            </View>
            {creditNotes.map((c) => (
              <Pressable
                key={c.id}
                testID={`gst-cn-${c.number}`}
                onPress={() => setCnInvoice(items.find((q) => q.id === c.invoiceId) || null)}
                style={({ pressed }) => [styles.invCard, pressed && { opacity: 0.92 }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.invTopRow}>
                    <Text style={[styles.invNo, { color: colors.error }]}>{c.number}</Text>
                    <Text style={styles.invDivider}>|</Text>
                    <Text style={styles.invDate}>{formatDate(c.date)}</Text>
                    <View style={styles.cnTag}>
                      <Text style={styles.cnTagText}>{c.section}</Text>
                    </View>
                  </View>
                  <Text style={styles.invCustomer} numberOfLines={1}>{c.billToName}</Text>
                  <Text style={styles.invGstin} numberOfLines={1}>
                    Against {displayInvNo(c.invoiceNumber)} · {CREDIT_REASONS[c.reason]}
                  </Text>
                </View>
                <View style={styles.invAmountWrap}>
                  <Text style={[styles.invTotal, { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
                    −{formatCurrency(c.total)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* Invoice list */}
        <View style={styles.listTitleRow}>
          <Text style={styles.listTitle}>INVOICES ({invoices.length})</Text>
        </View>
        <View style={styles.searchWrap}>
        <Ionicons name="search" size={16} color={colors.muted} />
        <TextInput
          testID="gst-search"
          placeholder="Customer / GSTIN / Invoice no."
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          style={styles.searchInput}
          autoCapitalize="none"
        />
        {query ? (
          <Pressable onPress={() => setQuery("")} hitSlop={8}>
            <Ionicons name="close-circle" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>


        {invoices.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="receipt-outline" size={28} color={colors.muted} />
            <Text style={styles.emptyText}>No invoices in this period.</Text>
          </View>
        ) : (
          <View style={styles.invList}>
            {invoices.map((it) => (
              <Pressable
                key={it.id}
                testID={`gst-inv-${it.number}`}
                onPress={() => setSelected(it)}
                style={({ pressed }) => [styles.invRow, pressed && { backgroundColor: colors.surfaceSecondary }]}
              >
                <View style={styles.invLine}>
                  <Text style={styles.invCustomer} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {it.billToName}
                  </Text>
                  <Text style={styles.invTotal} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {formatCurrency(it.total)}
                  </Text>
                </View>
                <View style={styles.invLine}>
                  {/* The month is already picked above, so the row shows
                      "19 Nov" (no year) — leaves room for both amounts. */}
                  <Text style={styles.invDate} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                    {formatDate(it.date).replace(/\s\d{4}$/, "")} • {displayInvNo(it.number)}
                  </Text>
                  <View style={styles.invTaxWrap}>
                    <Text
                      style={styles.invGstin}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      maxFontSizeMultiplier={1.1}
                    >
                      Taxable {formatCurrency(it.subTotal || 0)}
                    </Text>
                    <Text
                      testID={`gst-inv-gst-${it.number}`}
                      style={styles.invGstAmt}
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.1}
                    >
                      · GST {formatCurrency((it.cgstAmount || 0) + (it.sgstAmount || 0) + (it.igstAmount || 0))}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      <ActionSheet
        testID="gst-export-sheet"
        visible={exportSheet}
        onClose={() => setExportSheet(false)}
        title="Export GST report"
        subtitle={range.label}
        actions={[
          { key: "pdf", label: "Download PDF", ionicon: "document-outline", testID: "gst-export-pdf", onPress: () => { setExportSheet(false); exportPdf(); } },
          { key: "share", label: "Share PDF", ionicon: "share-social-outline", testID: "gst-export-share", onPress: () => { setExportSheet(false); shareStatement(); } },
          { key: "csv", label: "Download Excel", ionicon: "grid-outline", testID: "gst-export-csv", onPress: () => { setExportSheet(false); exportCsv(); } },
          { key: "gstr1", label: "GSTR-1 JSON (GST portal)", ionicon: "cloud-upload-outline", tone: "brand", testID: "gst-export-gstr1", onPress: () => { setExportSheet(false); exportGstr1(); } },
        ]}
      />
      <ActionSheet
        testID="gst-period-sheet"
        visible={periodSheet}
        onClose={() => setPeriodSheet(false)}
        title="Choose period"
        actions={chips.map((c) => ({
          key: c.key,
          label: c.label,
          ionicon: c.active ? "checkmark-circle" : "ellipse-outline",
          tone: c.active ? ("brand" as const) : undefined,
          testID: `gst-chip-${c.key}`,
          onPress: () => {
            setPeriodSheet(false);
            c.onPress();
          },
        }))}
      />

      <CreditNotesSheet
        invoice={cnInvoice}
        onClose={() => setCnInvoice(null)}
        onChanged={load}
        canManage={me?.role === "admin" || me?.role === "super_admin"}
      />

      <ActionSheet
        testID="gst-lock-sheet"
        visible={lockSheet}
        onClose={() => setLockSheet(false)}
        closeIcon
        title="GST Filing Lock"
        subtitle="Invoices & credit notes dated up to the picked month can't be created, edited, voided or cancelled."
        actions={[{ key: "save", label: lockPick ? `Lock up to ${monthLabel(lockPick)}` : "Remove Lock", ionicon: "lock-closed-outline", tone: "brand", testID: "gst-lock-save", onPress: saveLock }]}
      >
        <View style={styles.lockChips}>
          <Pressable testID="gst-lock-none" onPress={() => setLockPick("")} style={[styles.lockChip, !lockPick && styles.lockChipOn]}>
            <Text style={[styles.lockChipText, !lockPick && { color: "#FFFFFF" }]}>No lock</Text>
          </Pressable>
          {lockMonths.map((m) => (
            <Pressable key={m} testID={`gst-lock-${m}`} onPress={() => setLockPick(m)} style={[styles.lockChip, lockPick === m && styles.lockChipOn]}>
              <Text style={[styles.lockChipText, lockPick === m && { color: "#FFFFFF" }]}>{monthLabel(m)}</Text>
            </Pressable>
          ))}
        </View>
        {gstLock && (!lockPick || lockPick < gstLock) ? (
          <TextInput
            testID="gst-lock-reason"
            value={lockReason}
            onChangeText={setLockReason}
            placeholder="Reason to unlock (required)"
            placeholderTextColor={colors.muted}
            style={styles.lockInput}
          />
        ) : null}
        {lockHistory.length ? (
          <View style={{ gap: 4, marginBottom: spacing.sm }} testID="gst-lock-history">
            <Text style={styles.lockHistTitle}>HISTORY</Text>
            {lockHistory.slice(0, 6).map((h, i) => (
              <Text key={i} style={styles.lockHistText}>
                {fmtDateStd(h.at)} · {h.to ? `Locked to ${monthLabel(h.to)}` : "Unlocked"}
                {h.byName ? ` · ${h.byName}` : ""}
                {h.reason ? ` · ${h.reason}` : ""}
              </Text>
            ))}
          </View>
        ) : null}
      </ActionSheet>

      {/* Invoice GST detail sheet */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={!!selected}
        transparent
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        <View style={styles.detailBackdrop}>
          {/* translucent Modal → always pad the system nav-bar inset so
              the PDF/Share buttons never hide behind it (client report,
              Oct 2026). */}
          <View
            style={[
              styles.detailCard,
              { paddingBottom: spacing.lg + insets.bottom },
            ]}
          >
            {selected ? (
              <>
                <View style={styles.detailHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailNo}>{selected.number}</Text>
                    <Text style={styles.detailMeta}>
                      {formatDate(selected.date)}  {selected.billToName}
                    </Text>
                    {selected.billToGstin ? (
                      <Text style={styles.detailGstin}>GSTIN {selected.billToGstin}</Text>
                    ) : null}
                  </View>
                  <Pressable
                    testID="gst-detail-close"
                    onPress={() => setSelected(null)}
                    hitSlop={10}
                  >
                    <Ionicons name="close" size={22} color={colors.muted} />
                  </Pressable>
                </View>
                <ScrollView style={{ maxHeight: 320 }}>
                  {selected.items.map((it, i) => {
                    const taxable = it.qty * it.rate;
                    const cg = (taxable * it.cgstPct) / 100;
                    const sg = (taxable * it.sgstPct) / 100;
                    const ig = (taxable * (it.igstPct || 0)) / 100;
                    return (
                      <View key={i} style={styles.itemRow}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.itemName} numberOfLines={2}>
                            {it.name}
                            {it.hsn ? `  HSN ${it.hsn}` : ""}
                          </Text>
                          <Text style={styles.itemMeta}>
                            {it.qty} × {formatCurrency(it.rate)} = {formatCurrency(taxable)}
                          </Text>
                          <Text style={styles.itemTax}>
                            {ig
                              ? `IGST ${it.igstPct}% ${formatCurrency(ig)}`
                              : `CGST ${it.cgstPct}% ${formatCurrency(cg)}  SGST ${it.sgstPct}% ${formatCurrency(sg)}`}
                          </Text>
                        </View>
                        <Text style={styles.itemTotal}>
                          {formatCurrency(taxable + cg + sg + ig)}
                        </Text>
                      </View>
                    );
                  })}
                </ScrollView>
                <View style={styles.detailTotals}>
                  <View style={styles.detailTotalRow}>
                    <Text style={styles.detailTotalLbl}>Taxable</Text>
                    <Text style={styles.detailTotalVal}>{formatCurrency(selected.subTotal)}</Text>
                  </View>
                  <View style={styles.detailTotalRow}>
                    <Text style={styles.detailTotalLbl}>CGST</Text>
                    <Text style={styles.detailTotalVal}>{formatCurrency(selected.cgstAmount)}</Text>
                  </View>
                  <View style={styles.detailTotalRow}>
                    <Text style={styles.detailTotalLbl}>SGST</Text>
                    <Text style={styles.detailTotalVal}>{formatCurrency(selected.sgstAmount)}</Text>
                  </View>
                  <View style={styles.detailTotalRow}>
                    <Text style={styles.detailTotalLbl}>IGST</Text>
                    <Text style={styles.detailTotalVal}>{formatCurrency(selected.igstAmount || 0)}</Text>
                  </View>
                  <View style={[styles.detailTotalRow, styles.detailGrandRow]}>
                    <Text style={styles.detailGrandLbl}>Grand Total</Text>
                    <Text style={styles.detailGrandVal}>{formatCurrency(selected.total)}</Text>
                  </View>
                </View>
                <View style={styles.detailActions}>
                  <Pressable
                    testID="gst-detail-pdf"
                    onPress={() => openInvoicePdf(selected)}
                    style={({ pressed }) => [styles.detailActionBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="document-outline" size={15} color={colors.brandPrimary} />
                    <Text style={styles.detailActionText}>PDF</Text>
                  </Pressable>
                  <Pressable
                    testID="gst-detail-share"
                    onPress={() => shareInvoiceWa(selected)}
                    style={({ pressed }) => [styles.detailActionBtn, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="logo-whatsapp" size={15} color="#16A34A" />
                    <Text style={[styles.detailActionText, { color: "#16A34A" }]}>Share</Text>
                  </Pressable>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  cnBlock: { marginBottom: spacing.sm },
  lockBar: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, marginTop: spacing.sm, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, minHeight: 52, marginBottom: spacing.md },
  lockBarText: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  lockBarBtn: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  lockChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md },
  lockChip: { paddingHorizontal: 12, minHeight: 40, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  lockChipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  lockChipText: { fontSize: 12.5, fontWeight: "700", color: colors.onSurface },
  lockInput: { minHeight: input.height, borderRadius: input.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 14, color: colors.onSurface, marginBottom: spacing.md },
  lockHistTitle: { fontSize: 10.5, fontWeight: "800", color: colors.muted, letterSpacing: 0.6 },
  lockHistText: { fontSize: 11.5, fontWeight: "600", color: colors.muted },
  cnSummary: { backgroundColor: colors.errorBg, borderRadius: 14, padding: spacing.md, marginBottom: spacing.sm, gap: 6 },
  cnSumText: { fontSize: 12, fontWeight: "700", color: colors.error },
  cnNetRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cnNetLbl: { fontSize: 11, fontWeight: "800", color: colors.onSurface, letterSpacing: 0.4 },
  cnNetVal: { fontSize: 16, fontWeight: "900", color: colors.onSurface },
  cnTag: { marginLeft: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.errorBg },
  cnTagText: { fontSize: 10, fontWeight: "900", color: colors.error },

  screen: { flex: 1, backgroundColor: colors.surfaceSecondary },
  headerIconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  periodPick: { flexDirection: "row", alignItems: "center", gap: 4, height: 44, paddingHorizontal: spacing.sm },
  invValue: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  rateToggle: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", height: 36 },
  rateToggleText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  rateRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 },
  rateLbl: { fontSize: 12.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  rateVal: { fontFamily: monoFont, fontSize: 12.5, color: colors.onSurface },
  lockBarHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  lockBtn: { height: 36, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.brandPrimary, justifyContent: "center" },
  invList: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  invRow: { paddingHorizontal: spacing.md, paddingVertical: 12, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  invLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  periodRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  periodArrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  periodLabel: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  searchWrap: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, marginBottom: spacing.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: 44, fontSize: 14, color: colors.onSurface },
  summaryCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: spacing.md },
  summaryTitle: { fontSize: 13, fontWeight: "600", color: colors.muted },
  summaryGrid: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  summaryCell: { flex: 1, paddingVertical: 4 },
  summaryLbl: { fontSize: 12, fontWeight: "500", color: colors.muted },
  summaryVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  summaryDivider: { height: 1, backgroundColor: colors.divider, marginVertical: spacing.sm },
  grandRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  grandSub: { fontSize: 12, fontWeight: "500", color: colors.muted },
  grandVal: { fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.brandPrimary, marginTop: 2 },
  listTitleRow: { flexDirection: "row", alignItems: "center", marginTop: spacing.lg, marginBottom: spacing.sm },
  listTitle: { fontSize: 12, fontWeight: "700", color: colors.muted, letterSpacing: 0.5 },
  emptyWrap: { alignItems: "center", paddingVertical: spacing.xl, gap: 8 },
  emptyText: { fontSize: 13, fontWeight: "700", color: colors.muted },
  invCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    borderLeftColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  invTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    rowGap: 2,
  },
  invNo: { fontSize: 14, fontWeight: "900", color: colors.brandPrimary },
  invDivider: { fontSize: 12, fontWeight: "400", color: colors.border },
  invDate: { flexShrink: 0, fontSize: 12.5, color: colors.muted },
  invCustomer: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  invGstin: { flexShrink: 1, fontSize: 11.5, color: colors.muted },
  invTaxWrap: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", flexShrink: 1, minWidth: 0 },
  invGstAmt: { flexShrink: 0, marginLeft: 4, fontSize: 11.5, fontWeight: "700", color: colors.onSurface },
  invAmountWrap: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#EFF6FF",
    borderRadius: radius.md,
    paddingHorizontal: 8,
    maxWidth: 160,
    flexShrink: 0,
  },
  invTotal: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  detailBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    justifyContent: "flex-end",
  },
  detailCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: "85%",
  },
  detailHead: { flexDirection: "row", alignItems: "flex-start", marginBottom: spacing.sm },
  detailNo: { fontSize: 17, fontWeight: "900", color: colors.brandPrimary },
  detailMeta: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  detailGstin: { fontSize: 11, fontWeight: "700", color: colors.muted, marginTop: 2 },
  itemRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  itemName: { fontSize: 13, fontWeight: "800", color: colors.onSurface },
  itemMeta: { fontSize: 11, fontWeight: "700", color: colors.muted, marginTop: 2 },
  itemTax: { fontSize: 11, fontWeight: "700", color: colors.onSurfaceSecondary, marginTop: 2 },
  itemTotal: { fontSize: 13, fontWeight: "900", color: colors.onSurface },
  detailTotals: { marginTop: spacing.sm },
  detailTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  detailTotalLbl: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  detailTotalVal: { fontSize: 13, fontWeight: "800", color: colors.onSurface },
  detailGrandRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: 4,
    paddingTop: 8,
  },
  detailGrandLbl: { fontSize: 14, fontWeight: "900", color: colors.onSurface },
  detailGrandVal: { fontSize: 16, fontWeight: "900", color: "#16A34A" },
  detailActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  detailActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  detailActionText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
});
