import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, monoFont, radius, spacing } from "./theme";
import { formatDate } from "./store";
import type { SupervisorLedgerRow } from "./store";
import type { Expense } from "./types";

type Wallet = { totalAdvance: number; totalExpenses: number; totalSettled: number; remaining: number; rows: SupervisorLedgerRow[] };
type Tab = "all" | "salary" | "trip" | "settled";
type Row = { id: string; date: string; createdAt: string; tab: Exclude<Tab, "all">; label: string; amount: number; meta: string; tone: string; icon: string };

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "salary", label: "Salary Advance" },
  { key: "trip", label: "Trip Advance" },
  { key: "settled", label: "Settled" },
];

/** Driver Details → Advances sheet: Salary Advance + Trip Advance wallet
 *  summary, one merged history with filter tabs, Give Advance / Settle. */
export function DriverAdvancesPanel({
  wallet,
  salaryAdvances,
  salaryAdvanceThisMonth,
  monthLabel,
  onGive,
  onSettle,
}: {
  wallet: Wallet | null;
  salaryAdvances: Expense[];
  salaryAdvanceThisMonth: number;
  monthLabel: string;
  onGive?: () => void;
  onSettle: () => void;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const rows = useMemo<Row[]>(() => {
    const sal: Row[] = salaryAdvances.map((e) => ({
      id: e.id,
      date: (e.date || "").slice(0, 10),
      createdAt: e.createdAt || "",
      tab: "salary",
      label: "Salary Advance",
      amount: Number(e.amount) || 0,
      meta: [e.paymentMethod, e.note].filter(Boolean).join(" · "),
      tone: colors.brandPrimary,
      icon: "cash-outline",
    }));
    const led: Row[] = (wallet?.rows || []).map((r) => {
      const given = r.kind === "advance";
      const settled = r.kind === "settlement";
      return {
        id: r.id,
        date: (r.date || "").slice(0, 10),
        createdAt: r.createdAt || "",
        tab: settled ? "settled" : "trip",
        label: given ? "Trip Advance" : settled ? "Settled" : "Spent on trip",
        amount: Math.abs(Number(r.amount) || 0),
        meta: [r.paymentMethod, r.givenBy ? `by ${r.givenBy}` : "", r.note && r.note !== r.label && r.note !== "Trip Advance" ? r.note : given || settled ? "" : r.label]
          .filter(Boolean)
          .join(" · "),
        tone: given ? colors.success : settled ? colors.brandPrimary : colors.warningStrong,
        icon: given ? "arrow-down-circle-outline" : settled ? "checkmark-done-circle-outline" : "car-outline",
      };
    });
    return [...sal, ...led].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  }, [salaryAdvances, wallet]);
  const shown = tab === "all" ? rows : rows.filter((r) => r.tab === tab);
  const toSettle = wallet?.remaining ?? 0;

  return (
    <View>
      <View style={styles.sumRow}>
        <View style={styles.sumCard} testID="adv-sum-salary">
          <Text style={styles.sumLbl}>Salary Advance</Text>
          <Text style={styles.sumAmt} numberOfLines={1} adjustsFontSizeToFit>{rs(salaryAdvanceThisMonth)}</Text>
          <Text style={styles.sumHint} numberOfLines={2}>{monthLabel} · deducted from salary</Text>
        </View>
        <View style={styles.sumCard} testID="adv-sum-trip">
          <Text style={styles.sumLbl}>Trip Advance · To settle</Text>
          <Text style={[styles.sumAmt, toSettle < 0 && { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
            {toSettle < 0 ? "− " : ""}{rs(Math.abs(toSettle))}
          </Text>
          <Text style={styles.sumHint} numberOfLines={2}>
            Given {rs(wallet?.totalAdvance ?? 0)} · Spent {rs(wallet?.totalExpenses ?? 0)} · Settled {rs(wallet?.totalSettled ?? 0)}
          </Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <Pressable
              key={t.key}
              testID={`adv-tab-${t.key}`}
              onPress={() => setTab(t.key)}
              hitSlop={4}
              style={[styles.tab, on && styles.tabOn]}
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {shown.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="wallet-outline" size={28} color={colors.muted} />
          <Text style={styles.emptyText}>No advances yet.</Text>
        </View>
      ) : (
        shown.map((r) => (
          <View key={r.id} style={styles.row} testID={`adv-row-${r.id}`}>
            <View style={styles.rowIcon}>
              <Ionicons name={r.icon as any} size={18} color={r.tone} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowLbl}>{r.label}</Text>
              <Text style={styles.rowMeta} numberOfLines={1}>
                {[r.date ? formatDate(r.date + "T00:00:00") : "", r.meta].filter(Boolean).join(" · ")}
              </Text>
            </View>
            <Text style={[styles.rowAmt, { color: r.tone }]}>{rs(r.amount)}</Text>
          </View>
        ))
      )}

      <View style={styles.actions}>
        {onGive ? (
          <Pressable testID="adv-give-btn" onPress={onGive} style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed && { opacity: 0.85 }]}>
            <Ionicons name="add-circle-outline" size={18} color={colors.onBrand} />
            <Text style={[styles.btnText, { color: colors.onBrand }]}>Give Advance</Text>
          </Pressable>
        ) : null}
        <Pressable testID="adv-settle-btn" onPress={onSettle} style={({ pressed }) => [styles.btn, styles.btnSecondary, pressed && { opacity: 0.85 }]}>
          <Ionicons name="checkmark-done-outline" size={18} color={colors.brandPrimary} />
          <Text style={[styles.btnText, { color: colors.brandPrimary }]}>{toSettle !== 0 ? "Settle" : "Trip Ledger"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sumRow: { flexDirection: "row", gap: spacing.sm },
  sumCard: { flex: 1, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.divider },
  sumLbl: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.3 },
  sumAmt: { fontFamily: monoFont, fontSize: 20, fontWeight: "800", color: colors.onSurface, marginTop: 4 },
  sumHint: { fontSize: 11, color: colors.muted, marginTop: 4 },
  tabs: { flexDirection: "row", gap: 6, marginTop: spacing.md, marginBottom: spacing.sm },
  tab: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface },
  tabOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  tabText: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  tabTextOn: { color: colors.onBrandPrimary },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  rowLbl: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  rowMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  rowAmt: { fontFamily: monoFont, fontSize: 15, fontWeight: "700" },
  empty: { alignItems: "center", paddingVertical: spacing.lg, gap: 6 },
  emptyText: { fontSize: 13, color: colors.muted },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  btn: { flex: 1, height: 48, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnPrimary: { backgroundColor: colors.brand },
  btnSecondary: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  btnText: { fontSize: 15, fontWeight: "800" },
});
