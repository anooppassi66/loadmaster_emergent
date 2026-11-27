import { footerBar } from "../src/footerBar";
/**
 * Monthly Expenses Report — one-tap, per-driver breakdown of bhatta
 * and admin/supervisor expenses for a chosen month (client request,
 * Oct 2026, "Monthly Expenses Report" backlog item).
 *
 * Scope deliberately narrow:
 *   • Picks a month, lists every active driver as a card.
 *   • For each driver: Bhatta total (from driver_bhattas) + Expenses
 *     total (from expenses, filtered by driverId within the month) +
 *     Grand total; shows the number of load-wise bhatta rows and
 *     expense rows so the admin can drill in via existing screens.
 *   • Totals strip at the top: bhatta + expenses + grand across all
 *     drivers in the chosen month.
 *   • Share button renders a plain printable PDF (sharePdf helper).
 *
 * Data lives in local AsyncStorage via listBhattas + listExpenses, so
 * the report works fully offline — no new backend endpoints.
 */
import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import {
  formatCurrency,
  listBhattas,
  listDrivers,
  listExpenses,
  isWalletOnlyExpense,
} from "../src/store";
import type { Driver, DriverBhatta, Expense } from "../src/types";
import { docFileName, sharePdf } from "../src/pdf";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";

function ymKey(iso: string | undefined | null): string {
  // Robust YYYY-MM extraction for date strings in multiple shapes.
  if (!iso) return "";
  const s = String(iso).slice(0, 10);
  const m = /^(\d{4})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}` : "";
}
function monthLabel(ym: string): string {
  const [y, m] = ym.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleString("en-IN", { month: "long", year: "numeric" });
}
function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export default function MonthlyExpenseReportPage() {
  const router = useRouter();
  const toast = useToast();
  const { user: me } = useAuth();
  // Business name for automatic PDF file naming (client request, Oct 2026).
  const bizName = (me?.businessName || me?.name || "").trim() || undefined;
  const now = new Date();
  const [ym, setYm] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
  );
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [bhattas, setBhattas] = useState<DriverBhatta[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [d, b, e] = await Promise.all([
      listDrivers(),
      listBhattas(),
      listExpenses(),
    ]);
    setDrivers(d);
    setBhattas(b);
    setExpenses(e);
    setLoading(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const rows = useMemo(() => {
    const bByDriver = new Map<string, { total: number; count: number }>();
    for (const b of bhattas) {
      if (ymKey(b.date) !== ym) continue;
      const r = bByDriver.get(b.driverId) || { total: 0, count: 0 };
      r.total += b.amount || 0;
      r.count += 1;
      bByDriver.set(b.driverId, r);
    }
    const eByDriver = new Map<string, { total: number; count: number }>();
    for (const e of expenses) {
      if (!e.driverId) continue;
      if (isWalletOnlyExpense(e)) continue;
      if (ymKey(e.date) !== ym) continue;
      const r = eByDriver.get(e.driverId) || { total: 0, count: 0 };
      r.total += e.amount || 0;
      r.count += 1;
      eByDriver.set(e.driverId, r);
    }
    const active = drivers.filter((d) => !d.disabled);
    const list = active
      .map((d) => {
        const b = bByDriver.get(d.id) || { total: 0, count: 0 };
        const e = eByDriver.get(d.id) || { total: 0, count: 0 };
        return {
          driver: d,
          bhatta: b.total,
          bhattaCount: b.count,
          expense: e.total,
          expenseCount: e.count,
          total: b.total + e.total,
        };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);
    const sum = list.reduce(
      (a, r) => {
        a.bhatta += r.bhatta;
        a.expense += r.expense;
        a.total += r.total;
        return a;
      },
      { bhatta: 0, expense: 0, total: 0 },
    );
    return { list, sum };
  }, [drivers, bhattas, expenses, ym]);

  const onShare = async () => {
    if (rows.list.length === 0) {
      toast.show("No expenses to share for this month", "error");
      return;
    }
    const title = monthLabel(ym);
    const tr = rows.list
      .map(
        (r) => `
      <tr>
        <td>${r.driver.name}</td>
        <td class="n">${formatCurrency(r.bhatta)}</td>
        <td class="n">${formatCurrency(r.expense)}</td>
        <td class="n b">${formatCurrency(r.total)}</td>
      </tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  body{font-family:-apple-system,Roboto,Arial,sans-serif;margin:16px;color:#111;}
  h1{font-size:16px;margin:0 0 2px 0;}
  .sub{color:#666;font-size:11px;margin-bottom:12px;}
  table{width:100%;border-collapse:collapse;font-size:12px;}
  th,td{padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:left;}
  th{background:#f3f4f6;font-weight:700;}
  .n{text-align:right;font-variant-numeric:tabular-nums;}
  .b{font-weight:800;}
  tfoot td{font-weight:800;border-top:2px solid #111;}
</style></head><body>
  <h1>Monthly Expense Report</h1>
  <div class="sub">${title} &nbsp;·&nbsp; ${rows.list.length} driver(s)</div>
  <table>
    <thead><tr><th>Driver</th><th class="n">Bhatta</th><th class="n">Expenses</th><th class="n">Total</th></tr></thead>
    <tbody>${tr}</tbody>
    <tfoot><tr>
      <td>Total</td>
      <td class="n">${formatCurrency(rows.sum.bhatta)}</td>
      <td class="n">${formatCurrency(rows.sum.expense)}</td>
      <td class="n">${formatCurrency(rows.sum.total)}</td>
    </tr></tfoot>
  </table>
</body></html>`;
    await sharePdf(html, docFileName(bizName, "Monthly-Report", ym));
  };

  return (
    <View style={styles.page}>
      <ScreenHeader title="Monthly Expenses Report" subtitle="Driver bhatta & expenses, month by month" />
      <View style={styles.monthRow}>
        <Pressable
          testID="monthly-expense-prev"
          onPress={() => setYm((y) => shiftMonth(y, -1))}
          hitSlop={4}
          style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.navBtnText}>‹</Text>
        </Pressable>
        <View style={{ flex: 1, alignItems: "center" }}>
          <Text style={styles.monthText}>{monthLabel(ym)}</Text>
        </View>
        <Pressable
          testID="monthly-expense-next"
          onPress={() => setYm((y) => shiftMonth(y, 1))}
          hitSlop={4}
          style={({ pressed }) => [styles.navBtn, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.navBtnText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.sumStrip}>
        <View style={styles.sumCell}>
          <Text style={styles.sumLabel}>BHATTA</Text>
          <Text style={styles.sumAmt}>{formatCurrency(rows.sum.bhatta)}</Text>
        </View>
        <View style={styles.sumCell}>
          <Text style={styles.sumLabel}>EXPENSES</Text>
          <Text style={styles.sumAmt}>{formatCurrency(rows.sum.expense)}</Text>
        </View>
        <View style={styles.sumCell}>
          <Text style={styles.sumLabel}>TOTAL</Text>
          <Text style={[styles.sumAmt, { color: colors.brandPrimary }]}>
            {formatCurrency(rows.sum.total)}
          </Text>
        </View>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
        testID="monthly-expense-list"
      >
        {loading ? (
          <Text style={styles.empty}>Loading…</Text>
        ) : rows.list.length === 0 ? (
          <View style={styles.emptyCard} testID="monthly-expense-empty">
            <Ionicons name="receipt-outline" size={40} color={colors.muted} />
            <Text style={styles.emptyTitle}>No expenses this month</Text>
            <Text style={styles.emptyHint}>
              Driver bhatta and expenses for this month will appear here.
            </Text>
          </View>
        ) : (
          rows.list.map((r) => (
            <Pressable
              key={r.driver.id}
              testID={`monthly-expense-row-${r.driver.id}`}
              onPress={() =>
                router.push(`/supervisor-balance/${r.driver.id}?type=driver`)
              }
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.cardName}>{r.driver.name}</Text>
                <Text style={styles.cardMeta}>
                  Bhatta {formatCurrency(r.bhatta)} ({r.bhattaCount}) · Exp{" "}
                  {formatCurrency(r.expense)} ({r.expenseCount})
                </Text>
              </View>
              <Text style={styles.cardTotal}>{formatCurrency(r.total)}</Text>
            </Pressable>
          ))
        )}
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          testID="monthly-expense-share"
          onPress={onShare}
          disabled={rows.list.length === 0}
          style={({ pressed }) => [
            styles.shareBtn,
            rows.list.length === 0 && styles.shareBtnDisabled,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons
            name="share-outline"
            size={18}
            color={rows.list.length === 0 ? colors.muted : colors.onBrand}
          />
          <Text style={[styles.shareText, rows.list.length === 0 && { color: colors.muted }]}>
            Share PDF
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  navBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  navBtnText: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  monthText: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  sumStrip: {
    flexDirection: "row",
    margin: spacing.md,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  sumCell: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    alignItems: "center",
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  sumLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
    color: colors.onSurfaceSecondary,
  },
  sumAmt: { fontSize: 14, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    gap: spacing.sm,
  },
  cardName: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  cardMeta: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  cardTotal: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary },
  empty: {
    textAlign: "center",
    color: colors.muted,
    paddingVertical: spacing.lg,
  },
  footer: { ...footerBar, paddingBottom: spacing.md },
  shareBtn: {
    height: 44,
    flexDirection: "row",
    gap: 8,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
  },
  shareBtnDisabled: {
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  shareText: { color: colors.onBrand, fontSize: 14, fontWeight: "600" },
  emptyCard: {
    alignItems: "center",
    padding: spacing.xl,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  emptyHint: { fontSize: 12, color: colors.muted, textAlign: "center", lineHeight: 17 },
});
