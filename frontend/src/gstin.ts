const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const RE = /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$/;

/** Offline GSTIN check: format + official mod-36 check digit. */
export function isValidGstin(g: string): boolean {
  if (!RE.test(g)) return false;
  let total = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(g[i]) * (i % 2 ? 2 : 1);
    total += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (total % 36)) % 36] === g[14];
}

/** Picker hint for a customer: phone, plus GSTIN only when the customer has one. */
export function customerPickerHint(c: { phone?: string; gstin?: string }): string {
  const phone = (c.phone || "").trim();
  const gstin = (c.gstin || "").trim();
  if (!gstin) return phone;
  return phone ? `${phone}  •  GSTIN: ${gstin}` : `GSTIN: ${gstin}`;
}
