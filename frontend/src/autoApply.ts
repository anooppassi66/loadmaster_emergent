import { computeDebitStatus, generalPool } from "./ledgerStatus";
import { toDate } from "./dateFormat";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "14 Nov" — compact so preview rows fit next to the amount. */
const shortDay = (v?: string) => {
  const d = toDate(v);
  return d ? `${String(d.getDate()).padStart(2, "0")} ${MON[d.getMonth()]}` : "";
};
import { formatDcNo, formatInvNo } from "./store";
import type { Customer, Payment, QuoteRecord, Trip } from "./types";

export type AutoApplyRow = {
  id: string;
  label: string;
  /** Pending amount on this item before the new payment. */
  due: number;
  /** Portion of the new payment applied to it. */
  applied: number;
};

export type AutoApplyResult = {
  rows: AutoApplyRow[];
  /** Extra beyond every pending item → customer advance. */
  advance: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Preview of where an "Oldest first" (unlinked) payment goes — computed with
 * the SAME ledger engine (computeDebitStatus) by diffing the ledger before and
 * after adding the payment, so the preview always matches the real ledger:
 * opening balance first, then trips / invoices oldest-first.
 */
export function previewAutoApply(
  customer: Customer,
  trips: Trip[],
  payments: Payment[],
  invoices: QuoteRecord[],
  amount: number,
  todayKey: string,
): AutoApplyResult {
  const before = computeDebitStatus(customer, trips, payments, invoices, todayKey);
  const fake = { id: "__preview__", amount, date: todayKey } as Payment;
  const after = computeDebitStatus(customer, trips, [...payments, fake], invoices, todayKey);

  const opening = Number(customer.openingBalance || 0);
  const { general } = generalPool(customer, payments, invoices);
  const openDue = r2(Math.max(0, opening - general));
  const rows: AutoApplyRow[] = [];
  if (openDue > 0.004) {
    rows.push({ id: "__opening__", label: "Opening Balance", due: openDue, applied: r2(Math.min(amount, openDue)) });
  }

  const debits = [
    ...trips
      .filter((t) => !t.invoicedInInvoiceId)
      .map((t) => ({
        id: t.id,
        date: t.date,
        at: t.createdAt || "",
        label: `${t.dcNo ? `DC ${formatDcNo(t.dcNo)}` : "Trip"} · ${shortDay(t.date)}`,
      })),
    ...invoices.map((q) => ({
      id: q.id,
      date: q.date || "",
      at: q.createdAt || "",
      label: `${formatInvNo(q.number)} · ${shortDay(q.date)}`,
    })),
  ].sort((a, b) => (a.date === b.date ? a.at.localeCompare(b.at) : a.date.localeCompare(b.date)));

  let used = rows.length ? rows[0].applied : 0;
  for (const d of debits) {
    const b = before.get(d.id);
    const a = after.get(d.id);
    if (!b || b.due < 0.5) continue;
    const applied = r2(Math.max(0, (a?.paid || 0) - b.paid));
    used += applied;
    rows.push({ id: d.id, label: d.label, due: r2(b.due), applied });
  }
  return { rows, advance: r2(Math.max(0, amount - used)) };
}
