// Quick logic check of relativeTime (copied from src/CustomerCard.tsx) — run: TZ=Asia/Kolkata node relativeTime.check.js
function relativeTime(iso) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const d = dateOnly ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) {
    if (dateOnly) return "Today";
    const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  }
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();
const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const today = new Date();
const yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
const cases = [
  ["10s ago", ago(10e3)],
  ["1 min", ago(61e3)],
  ["45 min", ago(45 * 60e3)],
  ["1 hr", ago(61 * 60e3)],
  ["3 hr", ago(3 * 3600e3 + 5e3)],
  ["yesterday noon ISO", yest.toISOString()],
  ["3 days", ago(3 * 86400e3)],
  ["8 days", ago(8 * 86400e3)],
  ["date-only today", ymd(today)],
  ["date-only yesterday", ymd(yest)],
  ["future +2h", new Date(now + 2 * 3600e3).toISOString()],
  ["future date-only tomorrow", ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1))],
  ["garbage", "abc"],
];
for (const [k, v] of cases) console.log(k.padEnd(28), v.padEnd(26), "=>", JSON.stringify(relativeTime(v)));
