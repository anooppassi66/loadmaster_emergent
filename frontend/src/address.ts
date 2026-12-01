import { api } from "./api";
import { GST_STATES, gstStateLabel } from "./gstStates";
import type { Customer, ShippingAddress } from "./types";

/** "Telangana (36)" → "Telangana". */
export const stateName = (label?: string | null) => (label || "").replace(/\s*\(\d{2}\)\s*$/, "").trim();

/** One-line billing address: line, city, state PIN. Legacy customers
 *  (single free-text address) print exactly as before. */
export function fullAddress(c?: { address?: string; city?: string; state?: string; pincode?: string } | null): string {
  if (!c) return "";
  const line = (c.address || "").trim();
  const pin = (c.pincode || "").trim();
  const st = stateName(c.state);
  const tail = [st && !line.toLowerCase().includes(st.toLowerCase()) ? st : "", pin && !line.includes(pin) ? pin : ""]
    .filter(Boolean)
    .join(" - ");
  const city = (c.city || "").trim();
  return [line, city && !line.toLowerCase().includes(city.toLowerCase()) ? city : "", tail].filter(Boolean).join(", ");
}

/** State label ("Telangana (36)") from a state name or a GSTIN. */
export function stateLabelFromName(name?: string | null): string {
  const n = (name || "").trim().toLowerCase();
  const st = GST_STATES.find((s) => s.name.toLowerCase() === n);
  return st ? gstStateLabel(st) : "";
}
export function stateLabelFromGstin(gstin?: string | null): string {
  const st = GST_STATES.find((s) => s.code === (gstin || "").trim().slice(0, 2));
  return st ? gstStateLabel(st) : "";
}

export const pinIn = (text?: string | null) => /\b([1-9]\d{5})\b/.exec(text || "")?.[1] || "";

export type PinInfo = { city: string; district: string; state: string };
export const apiPincode = (pin: string) => api.get<PinInfo>(`/pincode/${pin}`);

/** Customer's own shipping addresses (empty when "Same as Billing"). */
export function shippingList(c?: Pick<Customer, "shippingSameAsBilling" | "shippingAddresses"> | null): ShippingAddress[] {
  if (!c || c.shippingSameAsBilling !== false) return [];
  return (c.shippingAddresses || []).filter((a) => fullAddress(a));
}
/** Main ship-to line, or "" when it is the billing address. */
export const primaryShipTo = (c?: Customer | null) => {
  const a = shippingList(c)[0];
  if (!a) return "";
  return a.label?.trim() ? `${a.label.trim()}: ${fullAddress(a)}` : fullAddress(a);
};
