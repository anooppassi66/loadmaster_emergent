/** Business details an invoice header needs. Returns the missing labels. */
export function missingBizFields(s: {
  businessName?: string;
  address?: string;
  gstin?: string;
  gstRegistered?: boolean;
}): string[] {
  const out: string[] = [];
  if (!(s.businessName || "").trim()) out.push("Business Name");
  if (!(s.address || "").trim()) out.push("Address");
  if (s.gstRegistered !== false && !(s.gstin || "").trim()) out.push("GSTIN");
  return out;
}

/** Where to fix the missing fields: name lives on Profile, the rest on Business Settings. */
export function bizFixRoute(missing: string[]): "/profile" | "/business-settings" {
  return missing.length === 1 && missing[0] === "Business Name"
    ? "/profile"
    : "/business-settings";
}
