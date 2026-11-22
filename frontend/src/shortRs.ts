/** Compact rupees for header subtitles: ₹15.2L, ₹1.3Cr, ₹4,000. */
export function shortRs(n: number): string {
  const a = Math.abs(n);
  if (a >= 9.995e6) return `₹${(a / 1e7).toFixed(1).replace(/\.0$/, "")}Cr`;
  if (a >= 1e5) return `₹${(a / 1e5).toFixed(1).replace(/\.0$/, "")}L`;
  return `₹${Math.round(a).toLocaleString("en-IN")}`;
}
