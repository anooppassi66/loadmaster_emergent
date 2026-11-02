// E-Way Bill — Phase 1 (no GSP API): the app pre-fills everything,
// exports the NIC bulk-upload JSON, and tracks the EWB number / validity
// the user gets back from ewaybillgst.gov.in.
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { api } from "./api";
import { posStateCode } from "./gstStates";
import { colors } from "./theme";
import type { EwayBill, QuoteRecord } from "./types";

/** Consignment value (incl. GST) above which an E-Way Bill is mandatory. */
export const EWB_THRESHOLD = 50000;
/** Cancellation is allowed only within 24 hours of generation. */
export const EWB_CANCEL_HOURS = 24;
const EXPIRING_HOURS = 8;

export type EwbStatusKey = "not_required" | "pending" | "active" | "expiring" | "expired" | "cancelled" | "excluded";
export type EwbStatus = { key: EwbStatusKey; label: string; icon: string; color: string; bg: string };

const STATUS: Record<EwbStatusKey, Omit<EwbStatus, "key">> = {
  not_required: { label: "EWB Not Required", icon: "remove-circle-outline", color: colors.muted, bg: colors.surfaceTertiary },
  pending: { label: "EWB Pending", icon: "time-outline", color: colors.warningStrong, bg: colors.warningBg },
  active: { label: "EWB Active", icon: "checkmark-circle", color: colors.successStrong, bg: colors.successBg },
  expiring: { label: "EWB Expiring Soon", icon: "alert-circle", color: colors.warningStrong, bg: colors.warningBg },
  expired: { label: "EWB Expired", icon: "close-circle", color: colors.error, bg: colors.errorBg },
  cancelled: { label: "EWB Cancelled", icon: "ban-outline", color: colors.error, bg: colors.errorBg },
  excluded: { label: "EWB Excluded", icon: "eye-off-outline", color: colors.muted, bg: colors.surfaceTertiary },
};

/** E-Way Bills apply only to issued GST tax invoices. */
export function ewbApplies(rec: QuoteRecord): boolean {
  return rec.documentType === "invoice" && !rec.billOfSupply && !rec.voided && rec.status !== "draft";
}

export function ewbRequired(rec: QuoteRecord): boolean {
  return ewbValue(rec) > ewbLimit(rec);
}

// ---- Threshold rules (Zoho-style) ----
// Inter-state: ₹50,000 (national rule, fixed). Intra-state: state-specific,
// set in Business Settings (default ₹50,000).
let RULES = { intraLimit: EWB_THRESHOLD, bizState: "" };
export function setEwbRules(s: { gstin?: string | null; ewbIntraThreshold?: number | null }) {
  const n = Number(s?.ewbIntraThreshold);
  RULES = { intraLimit: n > 0 ? n : EWB_THRESHOLD, bizState: (s?.gstin || "").trim().slice(0, 2) };
}

/** Destination state differs from the business's GSTIN state. */
export function ewbInterState(rec: QuoteRecord): boolean {
  const to = posStateCode(rec.placeOfSupply) || (rec.billToGstin || "").trim().slice(0, 2);
  return !!RULES.bizState && !!to && to !== RULES.bizState;
}

export function ewbLimit(rec: QuoteRecord): number {
  return ewbInterState(rec) ? EWB_THRESHOLD : RULES.intraLimit;
}

/** Consignment value = invoice total minus exempt / nil-rated (0% GST) goods. */
export function ewbValue(rec: QuoteRecord): number {
  const exempt = (rec.items || []).reduce((s, it) => {
    const gst = (Number(it.cgstPct) || 0) + (Number(it.sgstPct) || 0) + (Number(it.igstPct) || 0);
    return gst === 0 ? s + (Number(it.qty) || 0) * (Number(it.rate) || 0) : s;
  }, 0);
  return Math.max(0, (Number(rec.total) || 0) - exempt);
}

export function ewbStatus(rec: QuoteRecord, now = Date.now()): EwbStatus | null {
  if (!ewbApplies(rec)) return null;
  const e = rec.ewb;
  // Only invoices above the limit get E-Way Bills (bills already made stay visible).
  if (!ewbRequired(rec) && !e?.number) return null;
  let key: EwbStatusKey;
  if (e?.status === "cancelled") key = "cancelled";
  else if (e?.status === "excluded") key = "excluded";
  else if (e?.status === "generated" && e.validUntil) {
    const left = new Date(e.validUntil).getTime() - now;
    key = left <= 0 ? "expired" : left < EXPIRING_HOURS * 3600_000 ? "expiring" : "active";
  } else key = ewbRequired(rec) ? "pending" : "not_required";
  return { key, ...STATUS[key] };
}

/** Validity days: 1 day per 200 km (normal cargo), minimum 1. */
export function ewbValidityDays(km: number): number {
  return Math.max(1, Math.ceil((Number(km) || 0) / 200));
}

/** A "day" ends at midnight of the day following generation. */
export function ewbValidUntil(generatedAt: Date, km: number): Date {
  const d = new Date(generatedAt);
  d.setDate(d.getDate() + ewbValidityDays(km));
  d.setHours(23, 59, 59, 0);
  return d;
}

export function ewbCanCancel(e?: EwayBill | null, now = Date.now()): boolean {
  return !!e && e.status === "generated" && !!e.generatedAt && now - new Date(e.generatedAt).getTime() < EWB_CANCEL_HOURS * 3600_000;
}

/** "1234 5678 9012" for readability. */
export const formatEwbNo = (n?: string) => (n || "").replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");

/** Last 6-digit PIN inside a free-text address. */
export function pinFromAddress(addr?: string | null): string {
  const all = (addr || "").match(/\b\d{6}\b/g);
  return all ? all[all.length - 1] : "";
}

/** Invoice date older than 180 days can't get an E-Way Bill (GSTN rule, 2025). */
export function ewbDocTooOld(dateIso: string, now = new Date()): boolean {
  const d = new Date(dateIso + "T00:00:00");
  return (now.getTime() - d.getTime()) / 86400_000 > 180;
}

const r2 = (n: number) => +(Number(n) || 0).toFixed(2);

// ---- Direct generation through the backend (GSP) ----
export type EwbConfig = { direct: boolean; sandbox: boolean };
export type EwbRoute = Pick<EwayBill, "fromPin" | "fromPlace" | "toPin" | "toPlace" | "toAddress" | "distanceKm" | "vehicleNo" | "transporterId" | "transporterName">;
export type EwbAction = { reason?: string; remarks?: string; vehicleNo?: string; place?: string; fromPin?: string; remainingKm?: number };

export const apiEwbConfig = () => api.get<EwbConfig>("/ewb/config");
export const apiEwbGenerate = (invoiceId: string, r: EwbRoute) =>
  api.post<EwayBill>("/ewb/generate", { invoiceId, ...r, distanceKm: Math.round(Number(r.distanceKm) || 0) });
export const apiEwbAction = (op: "cancel" | "part-b" | "extend", invoiceId: string, a: EwbAction) =>
  api.post<EwayBill>(`/ewb/${op}`, { invoiceId, ...a });
const dmy = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

export type EwbBiz = { name: string; gstin: string; address: string };

/** NIC E-Way Bill bulk-upload JSON (one bill). */
export function buildEwbJson(rec: QuoteRecord, e: EwayBill, biz: EwbBiz) {
  const fromState = Number((biz.gstin || "36").slice(0, 2)) || 36;
  const toGstin = (rec.billToGstin || "").trim().toUpperCase();
  const toState = Number(toGstin.slice(0, 2)) || Number(posStateCode(rec.placeOfSupply)) || fromState;
  const actToState = Number(posStateCode(rec.placeOfSupply)) || toState;
  const items = (rec.items || []).map((it, i) => ({
    itemNo: i + 1,
    productName: it.name,
    productDesc: it.description || it.name,
    hsnCode: Number(String(it.hsn || "").replace(/\D/g, "")) || 0,
    quantity: Number(it.qty) || 0,
    qtyUnit: "OTH",
    taxableAmount: r2((Number(it.qty) || 0) * (Number(it.rate) || 0)),
    cgstRate: Number(it.cgstPct) || 0,
    sgstRate: Number(it.sgstPct) || 0,
    igstRate: Number(it.igstPct) || 0,
    cessRate: 0,
    cessNonAdvol: 0,
  }));
  return {
    version: "1.0.0621",
    billLists: [
      {
        userGstin: biz.gstin,
        supplyType: "O",
        subSupplyType: 1,
        subSupplyDesc: "",
        docType: "INV",
        docNo: rec.number,
        docDate: dmy(rec.date),
        transType: 1,
        fromGstin: biz.gstin,
        fromTrdName: biz.name,
        fromAddr1: biz.address.slice(0, 120),
        fromAddr2: "",
        fromPlace: e.fromPlace || "",
        fromPincode: Number(e.fromPin) || 0,
        fromStateCode: fromState,
        actualFromStateCode: fromState,
        toGstin: toGstin || "URP",
        toTrdName: rec.billToLegalName || rec.billToName,
        toAddr1: (e.toAddress || rec.billToAddress || "").slice(0, 120),
        toAddr2: "",
        toPlace: e.toPlace || "",
        toPincode: Number(e.toPin) || 0,
        toStateCode: toState,
        actualToStateCode: actToState,
        totalValue: r2(rec.subTotal),
        cgstValue: r2(rec.cgstAmount),
        sgstValue: r2(rec.sgstAmount),
        igstValue: r2(rec.igstAmount || 0),
        cessValue: 0,
        TotNonAdvolVal: 0,
        OthValue: 0,
        totInvValue: r2(rec.total),
        transMode: 1,
        transDistance: Math.round(Number(e.distanceKm) || 0),
        transporterName: e.transporterName || "",
        transporterId: e.transporterId || "",
        transDocNo: "",
        transDocDate: "",
        vehicleNo: (e.vehicleNo || "").replace(/[\s-]/g, "").toUpperCase(),
        vehicleType: "R",
        mainHsnCode: items[0]?.hsnCode || 0,
        itemList: items,
      },
    ],
  };
}

/** Save / share the JSON so it can be uploaded on the E-Way Bill portal. */
export async function shareEwbJson(json: object, filename: string): Promise<void> {
  const text = JSON.stringify(json, null, 2);
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  const uri = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, text);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: "application/json", dialogTitle: filename, UTI: "public.json" });
  }
}
