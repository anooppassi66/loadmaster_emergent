/**
 * App-wide date display standard (Nov 2026): "20 Nov 2026".
 *   formatDate      → 20 Nov 2026
 *   formatDateTime  → 20 Nov 2026, 3:45 PM
 *   formatDateRange → 01 Nov 2026 – 20 Nov 2026
 *   formatMonthYear → Nov 2026
 * Display only — stored/wire formats (ISO, DD-MM-YYYY) never change.
 */
export const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const pad = (n: number) => String(n).padStart(2, "0");

/** Parse ISO timestamp, YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY (local day). */
export function toDate(v?: string | number | Date | null): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  // Callers often append "T00:00:00" to a plain date; if the value was
  // already a full ISO timestamp that doubles the time part — drop it.
  const raw = v.trim().replace(/(T\d{2}:\d{2}[^T]*)T00:00:00$/, "$1");
  const dmy = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return new Date(+dmy[3], +dmy[2] - 1, +dmy[1]);
  const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) return new Date(+ymd[1], +ymd[2] - 1, +ymd[3]);
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

export function fmtDate(d: Date): string {
  return `${pad(d.getDate())} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtTime(d: Date): string {
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;
}

export function formatDate(v?: string | number | Date | null): string {
  const d = toDate(v);
  if (!d) return typeof v === "string" && v.trim() ? v : "—";
  return fmtDate(d);
}

export function formatDateTime(v?: string | number | Date | null): string {
  const d = toDate(v);
  if (!d) return typeof v === "string" && v.trim() ? v : "—";
  return `${fmtDate(d)}, ${fmtTime(d)}`;
}

export function formatDateRange(
  from?: string | number | Date | null,
  to?: string | number | Date | null,
): string {
  return `${formatDate(from)} – ${formatDate(to)}`;
}

export function formatMonthYear(v?: string | number | Date | null): string {
  const d = toDate(v);
  return d ? `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}` : "—";
}
