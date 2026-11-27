import { PayMethodChips, standardPayOptions } from "./PaymentUI";

/** One payment-method list for every advance / settlement popup
 *  (Give Advance, Add Advance, Edit Transaction, Settle). */
export const ADVANCE_METHODS = [
  "Cash",
  "PhonePe",
  "Google Pay",
  "Paytm",
  "UPI Scan",
  "Bank Transfer",
  "Cheque",
  "Other",
] as const;
export type AdvanceMethod = (typeof ADVANCE_METHODS)[number];

const ICONS: Record<AdvanceMethod, string> = {
  Cash: "cash-outline",
  PhonePe: "phone-portrait-outline",
  "Google Pay": "logo-google",
  Paytm: "wallet-outline",
  "UPI Scan": "qr-code-outline",
  "Bank Transfer": "business-outline",
  Cheque: "document-text-outline",
  Other: "ellipsis-horizontal-circle-outline",
};

/** Maps old saved values ("UPI", "Bank", "gpay"…) onto the list above so
 *  an edit popup always opens with the saved method selected. */
export function normalizeAdvanceMethod(m?: string | null): AdvanceMethod | "" {
  const v = (m || "").trim().toLowerCase();
  if (!v) return "";
  const exact = ADVANCE_METHODS.find((x) => x.toLowerCase() === v);
  if (exact) return exact;
  if (v.includes("phonepe")) return "PhonePe";
  if (v.includes("google") || v.includes("gpay")) return "Google Pay";
  if (v.includes("paytm")) return "Paytm";
  if (v.includes("upi")) return "UPI Scan";
  if (v.includes("bank") || v.includes("transfer") || v.includes("neft") || v.includes("imps")) return "Bank Transfer";
  if (v.includes("cheque") || v.includes("check")) return "Cheque";
  if (v.includes("cash")) return "Cash";
  return "Other";
}

export function advanceMethodIcon(m?: string | null): string {
  const n = normalizeAdvanceMethod(m);
  return n ? ICONS[n] : "wallet-outline";
}

export function AdvanceMethodChips({
  value,
  onChange,
  testIDFor,
}: {
  value: string;
  onChange: (m: AdvanceMethod) => void;
  testIDFor: (m: AdvanceMethod) => string;
}) {
  // Payment standard (Nov 2026): same 6 chips as every payment page.
  const selected = normalizeAdvanceMethod(value);
  return (
    <PayMethodChips
      label={null}
      options={standardPayOptions("Bank Transfer")}
      value={selected}
      onChange={(m) => onChange(m as AdvanceMethod)}
      testIDFor={(m) => testIDFor(m as AdvanceMethod)}
    />
  );
}
