/**
 * Payment method + note → one clean sub-line for payment rows.
 * - never repeats the method when the note only echoes it
 * - "Invoice INV-000107" / "invoice INV-107" → "INV-107" (no duplicate word)
 * Parts are joined with " • ".
 */
export function shortInvoiceRef(line: string): string {
  return line.replace(
    /(?:(?:gst\s*)?invoice\s*[:#-]?\s*)?INV[-\s]?0*(\d+)/gi,
    (_m, d) => `INV-${String(parseInt(d, 10)).padStart(3, "0")}`,
  );
}

export function paymentMethodNote(method?: string | null, note?: string | null): string {
  // Saved as "Account Transfer"; the payment standard calls it "Bank Transfer".
  const m = (method || "").trim().replace(/^account transfer$/i, "Bank Transfer");
  const n = shortInvoiceRef((note || "").trim());
  const mL = m.toLowerCase();
  const nL = n.toLowerCase();
  if (!m) return n;
  if (!n || mL === nL) return m;
  if (nL.startsWith(mL) && /^[\s•·,:-]/.test(n.slice(m.length))) {
    return `${m} • ${n.slice(m.length).replace(/^[\s•·,:-]+/, "")}`;
  }
  return `${m} • ${n}`;
}

/** "20 Nov 2026 • Google Pay • INV-107" */
export function paymentMetaLine(date: string, method?: string | null, note?: string | null): string {
  return [date, paymentMethodNote(method, note)].filter(Boolean).join(" • ");
}
