/** Compact rupees for header subtitles: ₹15.2L, ₹1.3Cr, ₹4,000 (digits = decimals). */
export function shortRs(n: number, digits = 1): string {
  const a = Math.abs(n);
  const trim = (v: number) => v.toFixed(digits).replace(/\.?0+$/, "");
  if (a >= 9.995e6) return `₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `₹${trim(a / 1e5)}L`;
  return `₹${Math.round(a).toLocaleString("en-IN")}`;
}
