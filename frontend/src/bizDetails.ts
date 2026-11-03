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

/** Brand name for invoice headers: the tenant's settings name, else the
 *  signed-in owner's registered business name — never the parent
 *  "LoadMaster" brand. */
export async function ownerBrandName(fromSettings?: string): Promise<string> {
  const s = (fromSettings || "").trim();
  if (s) return s;
  const { getCurrentUser } = await import("./store");
  const u = await getCurrentUser();
  return ((u as any)?.businessName || "").trim();
}
