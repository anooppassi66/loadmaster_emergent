// Supplier + payment status of a trip's purchase — one source for the
// Trip Overview card and the All Trips → Trip Details sheet, matching
// what getSupplierLedger books (explicit supplier, else the LP's).
import type { Customer, LoadingPoint, Trip } from "./types";
import { formatCurrency } from "./store";

export type TripSupplierInfo = {
  supplierId: string;
  name: string;
  tone: "paid" | "partial" | "unpaid";
  /** e.g. "Paid ✓ (Cash)", "₹1,000 paid · ₹1,000 due", "Unpaid". */
  status: string;
};

const rs = (n: number) => formatCurrency(n).replace(/\.00$/, "");

export function tripSupplierInfo(
  t: Trip,
  loadingPoints: LoadingPoint[],
  suppliers: Customer[],
): TripSupplierInfo | null {
  const sid = t.purchaseSupplierId || loadingPoints.find((l) => l.id === t.loadingPointId)?.supplierId || null;
  const sup = sid ? suppliers.find((s) => s.id === sid) : undefined;
  if (!sid || !sup) return null;
  const qty = Number(t.purchaseQuantity ?? t.quantity) || 0;
  const rate = Number(t.purchaseRate ?? t.costPerUnit) || 0;
  const total = Math.round(qty * rate * 100) / 100;
  const paidNow = Math.min(total, Number(t.purchasePaidAmount) || 0);
  const advance = t.paymentSource === "advance";
  const paid = advance ? total : paidNow;
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);
  let status: string;
  let tone: TripSupplierInfo["tone"];
  if (total > 0 && due === 0) {
    tone = "paid";
    const mode = t.purchasePaidVia === "upi" ? "UPI" : t.purchasePaidMode;
    status = advance && paidNow < total ? "Paid from advance" : `Paid ✓${mode ? ` (${mode})` : ""}`;
  } else if (paid > 0) {
    tone = "partial";
    status = `${rs(paid)} paid${t.purchasePaidMode ? ` (${t.purchasePaidMode})` : ""} · ${rs(due)} due`;
  } else {
    tone = "unpaid";
    status = total > 0 ? `Unpaid · ${rs(total)} due` : "Unpaid";
  }
  return { supplierId: sid, name: sup.name, tone, status };
}
