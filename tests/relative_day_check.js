// Unit check of CustomerCard relativeDay() "Last seen" formatting (copied logic from /app/frontend/src/CustomerCard.tsx)
function relativeDay(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const now = new Date();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const opts = { day: "numeric", month: "short" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-IN", opts);
}
const now = new Date();
const ago = (n) => { const d = new Date(now); d.setDate(d.getDate() - n); return d.toISOString(); };
const cases = [
  ["now", now.toISOString()],
  ["1d", ago(1)], ["2d", ago(2)], ["6d", ago(6)], ["7d", ago(7)], ["30d", ago(30)],
  ["prev year", "2025-11-12T10:00:00.000Z"],
  ["future", ago(-3)],
  ["date-only", "2026-11-12"],
  ["invalid", "garbage"],
];
for (const [k, v] of cases) console.log(k.padEnd(10), v.padEnd(28), "=>", JSON.stringify("Last seen " + relativeDay(v)));
