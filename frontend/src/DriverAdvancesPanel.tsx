import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, monoFont, radius, spacing } from "./theme";
import { formatDate } from "./store";
import type { SupervisorLedgerRow } from "./store";

type Wallet = { totalAdvance: number; totalExpenses: number; totalSettled: number; remaining: number; rows: SupervisorLedgerRow[] };
type Group = { day: string; given: SupervisorLedgerRow[]; spent: SupervisorLedgerRow[]; settled: SupervisorLedgerRow[] };

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const abs = (r: SupervisorLedgerRow) => Math.abs(Number(r.amount) || 0);
const sum = (rows: SupervisorLedgerRow[]) => rows.reduce((s, r) => s + abs(r), 0);
const signed = (rows: SupervisorLedgerRow[]) => rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
const dayOf = (d?: string | null) => (d || "").slice(0, 10);
const clean = (s?: string | null) => (s || "").replace(/\s{2,}/g, " ").trim();

/** Driver Details → Trip Advance sheet (Trip Advance only):
 *  ① To Settle ② Given · Spent · Settled ③ Give / Settle (44px)
 *  ④ Trip-wise history (one card per advance date, same date-linked rule
 *  as the wallet ledger) ⑤ "View full ledger" link. */
export function DriverAdvancesPanel({
  wallet,
  onGive,
  onSettle,
  onLedger,
}: {
  wallet: Wallet | null;
  onGive?: () => void;
  /** Settle one advance-date card (amount pre-filled). */
  onSettle: (advanceDate: string, amount: number) => void;
  onLedger: () => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    const get = (day: string) => {
      if (!map.has(day)) map.set(day, { day, given: [], spent: [], settled: [] });
      return map.get(day)!;
    };
    for (const r of wallet?.rows || []) {
      if (r.kind === "advance") get(dayOf(r.date)).given.push(r);
      else if (r.kind === "settlement") get(dayOf(r.advanceDate || r.date)).settled.push(r);
      else get(dayOf(r.date)).spent.push(r);
    }
    return [...map.values()]
      .filter((g) => sum(g.given) > 0)
      .map((g) => ({ ...g, bal: Math.round(signed([...g.given, ...g.spent, ...g.settled])) }))
      .sort((a, b) => b.day.localeCompare(a.day));
  }, [wallet]);
  const toSettle = Math.round(wallet?.remaining ?? 0);
  // Top Settle → oldest card that still has money with the driver.
  const nextPending = [...groups].reverse().find((g) => g.bal > 0);

  return (
    <View>
      <View style={styles.hero} testID="adv-sum-trip">
        <Text style={styles.heroLbl}>To Settle</Text>
        {toSettle === 0 ? (
          <Text style={[styles.heroAmt, { color: colors.success }]} testID="adv-all-settled">All settled ✓</Text>
        ) : (
          <Text style={[styles.heroAmt, toSettle < 0 && { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
            {toSettle < 0 ? "− " : ""}{rs(Math.abs(toSettle))}
          </Text>
        )}
        <View style={styles.heroGrid}>
          {([["Given", wallet?.totalAdvance ?? 0], ["Spent", wallet?.totalExpenses ?? 0], ["Settled", wallet?.totalSettled ?? 0]] as const).map(([l, v]) => (
            <View key={l} style={styles.heroCell}>
              <Text style={styles.cellLbl}>{l}</Text>
              <Text style={styles.cellVal} numberOfLines={1} adjustsFontSizeToFit>{rs(v)}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        {onGive ? (
          <Pressable testID="adv-give-btn" onPress={onGive} style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed && { opacity: 0.85 }]}>
            <Ionicons name="add" size={18} color={colors.onBrand} />
            <Text style={[styles.btnText, { color: colors.onBrand }]} numberOfLines={1}>Give Advance</Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="adv-settle-btn"
          disabled={!nextPending}
          onPress={() => nextPending && onSettle(nextPending.day, nextPending.bal)}
          accessibilityState={{ disabled: !nextPending }}
          style={({ pressed }) => [styles.btn, nextPending ? styles.btnSecondary : styles.btnDisabled, pressed && nextPending && { opacity: 0.85 }]}
        >
          <Ionicons name="checkmark-done" size={18} color={nextPending ? colors.brandPrimary : colors.muted} />
          <Text style={[styles.btnText, { color: nextPending ? colors.brandPrimary : colors.muted }]}>Settle</Text>
        </Pressable>
      </View>

      <Text style={styles.section}>TRIP-WISE HISTORY</Text>
      {groups.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="wallet-outline" size={28} color={colors.muted} />
          <Text style={styles.emptyText}>No trip advances yet.</Text>
        </View>
      ) : (
        groups.map((g) => {
          const first = g.given[0];
          const status = g.bal > 0 ? { t: "Pending", bg: colors.warningBg, fg: colors.warningStrong } : g.bal < 0 ? { t: "Overspent", bg: colors.errorBg, fg: colors.error } : { t: "Settled ✓", bg: colors.successBg, fg: colors.success };
          return (
            <View key={g.day} style={styles.card} testID={`adv-group-${g.day}`}>
              <View style={styles.cardHead}>
                <Text style={styles.cardDate}>{formatDate(g.day + "T00:00:00")}</Text>
                <View style={[styles.chip, { backgroundColor: status.bg }]} testID={`adv-group-status-${g.day}`}>
                  <Text style={[styles.chipText, { color: status.fg }]}>{status.t}</Text>
                </View>
              </View>
              <Text style={styles.given}>
                Given {rs(sum(g.given))}
                <Text style={styles.meta}>
                  {[first?.paymentMethod, first?.givenBy ? `by ${first.givenBy}` : ""].filter(Boolean).map((x) => ` · ${x}`).join("")}
                </Text>
              </Text>
              {[...g.spent, ...g.settled].map((r) => (
                <View key={r.id} style={styles.line}>
                  <Text style={styles.lineLbl} numberOfLines={1}>
                    {r.kind === "settlement"
                      ? ["Settled", r.paymentMethod].filter(Boolean).join(" · ")
                      : [clean(r.label), clean(r.note)].filter(Boolean).join(" · ")}
                  </Text>
                  <Text style={[styles.lineAmt, r.kind === "settlement" && { color: colors.brandPrimary }]}>− {rs(abs(r))}</Text>
                </View>
              ))}
              <View style={styles.cardFoot}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.footMeta} numberOfLines={1}>Spent {rs(sum(g.spent))} · Settled {rs(sum(g.settled))}</Text>
                  <Text style={[styles.balText, { color: status.fg }]}>
                    Balance {g.bal < 0 ? "− " : ""}{rs(Math.abs(g.bal))}
                  </Text>
                </View>
                {g.bal > 0 ? (
                  <Pressable testID={`adv-group-settle-${g.day}`} onPress={() => onSettle(g.day, g.bal)} hitSlop={6} style={styles.smallBtn}>
                    <Text style={styles.smallBtnText}>Settle</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}
      <Pressable testID="adv-ledger-link" onPress={onLedger} hitSlop={8} style={styles.ledgerLink}>
        <Text style={styles.ledgerText}>View full ledger</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.brandPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.divider },
  heroLbl: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  heroAmt: { fontFamily: monoFont, fontSize: 24, fontWeight: "800", color: colors.brandPrimary, marginTop: 2 },
  heroGrid: { flexDirection: "row", marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  heroCell: { flex: 1 },
  cellLbl: { fontSize: 12, fontWeight: "700", color: colors.muted },
  cellVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  btn: { flex: 1, height: 44, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: spacing.sm },
  btnPrimary: { backgroundColor: colors.brand },
  btnSecondary: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  btnDisabled: { borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.surfaceSecondary },
  btnText: { fontSize: 14, fontWeight: "700" },
  section: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.6, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { borderWidth: 1, borderColor: colors.divider, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, backgroundColor: colors.surface },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  cardDate: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  chipText: { fontSize: 12, fontWeight: "800" },
  given: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: 4 },
  meta: { fontSize: 12, fontWeight: "400", color: colors.muted },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, marginTop: 8 },
  lineLbl: { flex: 1, fontSize: 13, color: colors.onSurfaceSecondary },
  lineAmt: { fontFamily: monoFont, fontSize: 13, fontWeight: "700", color: colors.onSurface },
  cardFoot: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  footMeta: { fontSize: 12, color: colors.muted },
  balText: { fontSize: 14, fontWeight: "800", marginTop: 2 },
  smallBtn: { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: "center", backgroundColor: colors.brandTertiary },
  smallBtnText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  empty: { alignItems: "center", paddingVertical: spacing.lg, gap: 6 },
  emptyText: { fontSize: 13, color: colors.muted },
  ledgerLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, marginTop: spacing.sm, minHeight: 44 },
  ledgerText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
});
