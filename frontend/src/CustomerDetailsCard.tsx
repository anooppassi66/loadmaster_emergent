import type { Customer } from "./types";

/** One rule for GST vs Non-GST everywhere: the Customer Type field, or —
 *  for legacy / imported customers without it — whether a GSTIN is saved. */
export function isGstCustomer(c?: Pick<Customer, "customerType" | "gstin"> | null): boolean {
  if (!c) return false;
  return c.customerType != null ? c.customerType === "gst" : !!(c.gstin || "").trim();
}
