import type { Customer, Payment, QuoteRecord, Trip } from "./types";

export type DebitStatus = {
  label: string;
  tone: "paid" | "partial" | "due" | "overdue";
  due: number;
  paid: number;
};

const DEFAULT_CREDIT_DAYS = 0; // due on the trip's created day

/**
 * Zoho-Books-style payment status for one customer's trips and GST invoices.
 * Single source of truth for the Customer Ledger AND the Invoices page.
 * 1) A payment recorded against a specific invoice settles THAT invoice.
 * 2) Every other payment + advance clears the opening balance, then
 *    un-invoiced trips / invoices oldest-first (FIFO).
 * Unpaid rows past the customer's credit days are OVERDUE.
 */
/** Invoice-linked payments settle that invoice; everything else (plus the
 *  customer's advance) forms the general FIFO pool. */
export function generalPool(
  customer: Customer,
  payments: Payment[],
  invoices: QuoteRecord[],
): { linkedPaid: Map<string, number>; general: number } {
  const linkedPaid = new Map<string, number>();
  let general = Number(customer.advancePayment || 0);
  for (const p of payments) {
    const inv = p.invoiceId ? invoices.find((q) => q.id === p.invoiceId) : undefined;
    if (inv) {
      const left = (Number(inv.total) || 0) - (linkedPaid.get(inv.id) || 0);
      const take = Math.max(0, Math.min(p.amount, left));
      linkedPaid.set(inv.id, (linkedPaid.get(inv.id) || 0) + take);
      general += p.amount - take;
    } else {
      general += p.amount;
    }
  }
  return { linkedPaid, general };
}

export function computeDebitStatus(
  customer: Customer,
  trips: Trip[],
  payments: Payment[],
  invoices: QuoteRecord[],
  todayKey: string,
): Map<string, DebitStatus> {
  const map = new Map<string, DebitStatus>();
  const credit = customer.creditDays ?? DEFAULT_CREDIT_DAYS;
  const { linkedPaid, general } = generalPool(customer, payments, invoices);
  let pool = general - Number(customer.openingBalance || 0);
  if (pool < 0) pool = 0;
  const debits = [
    ...trips
      .filter((t) => !t.invoicedInInvoiceId)
      .map((t) => ({ id: t.id, trip: true, date: t.date, at: t.createdAt || "", amt: t.amount, due: "" })),
    ...invoices.map((q) => ({
      id: q.id,
      trip: false,
      date: q.date || "",
      at: q.createdAt || "",
      amt: Number(q.total) || 0,
      due: q.dueDate || "",
    })),
  ].sort((a, b) => (a.date === b.date ? a.at.localeCompare(b.at) : a.date.localeCompare(b.date)));
  const today = new Date(`${todayKey}T00:00:00`);
  const dayWord = (n: number) => `${n} DAY${n === 1 ? "" : "S"}`;
  for (const d of debits) {
    const pre = d.trip ? 0 : linkedPaid.get(d.id) || 0;
    const fifo = Math.min(pool, Math.max(0, d.amt - pre));
    pool -= fifo;
    const paid = pre + fifo;
    const due = Math.max(0, d.amt - paid);
    if (due < 0.5) {
      map.set(d.id, { label: "PAID", tone: "paid", due: 0, paid });
      continue;
    }
    // Due date = the invoice's own Due Date when set; otherwise the
    // transaction date (local day) + credit days (older invoices, trips).
    const c = new Date(d.date || d.at);
    const created = isNaN(c.getTime())
      ? today
      : new Date(c.getFullYear(), c.getMonth(), c.getDate());
    const dueOn = d.due ? new Date(`${d.due.slice(0, 10)}T00:00:00`) : null;
    const over =
      dueOn && !isNaN(dueOn.getTime())
        ? Math.round((today.getTime() - dueOn.getTime()) / 86400000)
        : Math.round((today.getTime() - created.getTime()) / 86400000) - credit;
    if (over > 0) {
      map.set(d.id, { label: `OVERDUE BY ${dayWord(over)}`, tone: "overdue", due, paid });
    } else if (paid > 0) {
      map.set(d.id, { label: "PARTIALLY PAID", tone: "partial", due, paid });
    } else if (over === 0) {
      map.set(d.id, { label: "DUE TODAY", tone: "due", due, paid });
    } else {
      map.set(d.id, { label: `DUE IN ${dayWord(-over)}`, tone: "due", due, paid });
    }
  }
  return map;
}
