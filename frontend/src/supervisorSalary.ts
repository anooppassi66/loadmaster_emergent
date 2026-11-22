import type { Attendance, SupervisorSalary } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");
export const ymKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const monthName = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

/** Supervisor month maths: absent = full-day cut, half = half-day cut,
 *  unmarked days are not cut. Paid includes advance recovered. */
export function supervisorMonth(monthly: number, month: string, att: Attendance[], salaries: SupervisorSalary[]) {
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthAtt = att.filter((a) => a.date.startsWith(month));
  const present = monthAtt.filter((a) => a.status === "present").length;
  const half = monthAtt.filter((a) => a.status === "half").length;
  const absent = monthAtt.filter((a) => a.status === "absent").length;
  const now = ymKey(new Date());
  const elapsed = month === now ? new Date().getDate() : month < now ? daysInMonth : 0;
  const notMarked = Math.max(0, elapsed - present - half - absent);
  const payable = Math.max(0, Math.round(monthly - (monthly / daysInMonth) * (absent + half * 0.5)));
  const paid = salaries.filter((s) => s.month === month).reduce((a, s) => a + s.amount + (s.advanceDeducted || 0), 0);
  return { daysInMonth, monthAtt, present, half, absent, notMarked, payable, paid, pending: Math.max(0, payable - paid) };
}

const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Salary slip for one supervisor payment (PDF / WhatsApp share). */
export function buildSupervisorSlip(input: {
  business: string;
  name: string;
  phone?: string;
  monthly: number;
  pay: SupervisorSalary;
  att: Attendance[];
  salaries: SupervisorSalary[];
}) {
  const { business, name, phone, monthly, pay } = input;
  const c = supervisorMonth(monthly, pay.month, input.att, input.salaries);
  const label = monthName(pay.month);
  const total = pay.amount + (pay.advanceDeducted || 0);
  const row = (k: string, v: string, b = false) =>
    `<tr><td>${k}</td><td class="n"${b ? ' style="font-weight:800"' : ""}>${v}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>body{font-family:-apple-system,Roboto,Arial,sans-serif;color:#0f172a;margin:24px;font-size:13px}
h1{font-size:18px;margin:0}.muted{color:#64748b}table{width:100%;border-collapse:collapse;margin-top:14px}
td{border-bottom:1px solid #e2e8f0;padding:8px 6px}.n{text-align:right;white-space:nowrap}
.box{border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-top:14px}h2{font-size:12px;letter-spacing:.6px;color:#64748b;margin:18px 0 0;text-transform:uppercase}</style></head><body>
<h1>${esc(business || "Salary Slip")}</h1><div class="muted">Salary Slip · ${label}</div>
<div class="box"><b>${esc(name)}</b> · Supervisor${phone ? ` · ${esc(phone)}` : ""}<br/><span class="muted">Paid on ${pay.date.split("-").reverse().join("-")} · ${esc(pay.method || "Cash")}</span></div>
<h2>Attendance</h2><table>${row("Present", String(c.present))}${row("Half day", String(c.half))}${row("Absent", String(c.absent))}${row("Not marked", String(c.notMarked))}</table>
<h2>Salary</h2><table>${row("Monthly salary", money(monthly))}${row("Payable for the month", money(c.payable))}${row("This payment (cash)", money(pay.amount))}${pay.advanceDeducted ? row("Recovered from advance", money(pay.advanceDeducted)) : ""}${row("This payment total", money(total), true)}${row("Total paid for the month", money(c.paid))}${row("Pending", money(c.pending), true)}</table>
${pay.note ? `<p class="muted">Note: ${esc(pay.note)}</p>` : ""}
</body></html>`;
  const summary = `${business ? business + "\n" : ""}Salary slip — ${name} (${label})\nPaid: ${money(total)} on ${pay.date.split("-").reverse().join("-")}\nPayable: ${money(c.payable)} · Pending: ${money(c.pending)}`;
  return { html, summary };
}
