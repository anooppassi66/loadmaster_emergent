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
const sum = (rows: SupervisorLedgerRow[]) => rows.reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
const dayOf = (d?: string | null) => (d || "").slice(0, 10);

/** Driver Details → Trip Advance sheet: wallet summary + advance-wise
 *  history (each advance with the trip spends/settlements linked to its
 *  date — the same date-linked rule the wallet ledger uses). */
export function DriverAdvancesPanel({
  wallet,
  onGive,
  onSettle,
}: {
  wallet: Wallet | null;
  onGive?: () => void;
  onSettle: () => void;
}) {
  const groups = useMemo<Group[]>(() => {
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
    // Only days that carry an advance form a card (wallet rule).
    return [...map.values()].filter((g) => g.given.length > 0).sort((a, b) => b.day.localeCompare(a.day));
  }, [wallet]);
  const toSettle = wallet?.remaining ?? 0;

  return (
    <View>
      <View style={styles.hero} testID="adv-sum-trip">
        <Text style={styles.heroLbl}>To Settle</Text>
        <Text style={[styles.heroAmt, toSettle < 0 && { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
          {toSettle < 0 ? "− " : ""}{rs(Math.abs(toSettle))}
        </Text>
        <View style={styles.heroGrid}>
          {[
            ["Total Given", wallet?.totalAdvance ?? 0],
            ["Spent", wallet?.totalExpenses ?? 0],
            ["Settled", wallet?.totalSettled ?? 0],
          ].map(([l, v]) => (
            <View key={l as string} style={styles.heroCell}>
              <Text style={styles.cellLbl}>{l as string}</Text>
              <Text style={styles.cellVal} numberOfLines={1} adjustsFontSizeToFit>{rs(v as number)}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        {onGive ? (
          <Pressable testID="adv-give-btn" onPress={onGive} style={({ pressed }) => [styles.btn, styles.btnPrimary, pressed && { opacity: 0.85 }]}>
            <Ionicons name="add-circle-outline" size={18} color={colors.onBrand} />
            <Text style={[styles.btnText, { color: colors.onBrand }]} numberOfLines={1}>Give Trip Advance</Text>
          </Pressable>
        ) : null}
        <Pressable testID="adv-settle-btn" onPress={onSettle} style={({ pressed }) => [styles.btn, styles.btnSecondary, pressed && { opacity: 0.85 }]}>
          <Ionicons name="checkmark-done-outline" size={18} color={colors.brandPrimary} />
          <Text style={[styles.btnText, { color: colors.brandPrimary }]}>Settle</Text>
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
          const given = sum(g.given);
          // Signed ledger amounts (advance +, debits −) — same as the ledger.
          const bal = [...g.given, ...g.spent, ...g.settled].reduce((s, r) => s + (Number(r.amount) || 0), 0);
          const first = g.given[0];
          return (
            <View key={g.day} style={styles.card} testID={`adv-group-${g.day}`}>
              <View style={styles.cardHead}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle}>{formatDate(g.day + "T00:00:00")} · Given {rs(given)}</Text>
                  <Text style={styles.meta} numberOfLines={1}>
                    {[first?.paymentMethod, first?.givenBy ? `by ${first.givenBy}` : ""].filter(Boolean).join(" · ") || "Trip Advance"}
                  </Text>
                </View>
              </View>
              {[...g.spent, ...g.settled].map((r) => (
                <View key={r.id} style={styles.line}>
                  <Text style={styles.lineLbl} numberOfLines={1}>
                    − {r.kind === "settlement" ? "Settled" : r.note || r.label}
                  </Text>
                  <Text style={styles.lineAmt}>{rs(Math.abs(Number(r.amount) || 0))}</Text>
                </View>
              ))}
              <View style={styles.cardFoot}>
                <Text style={[styles.balText, bal < 0 && { color: colors.error }, bal === 0 && { color: colors.success }]}>
                  {bal === 0 ? "Settled ✓" : `Balance ${bal < 0 ? "− " : ""}${rs(Math.abs(bal))}`}
                </Text>
                {bal !== 0 ? (
                  <Pressable testID={`adv-group-settle-${g.day}`} onPress={onSettle} hitSlop={8} style={styles.smallBtn}>
                    <Text style={styles.smallBtnText}>Settle</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}
      <Pressable testID="adv-ledger-link" onPress={onSettle} hitSlop={8} style={styles.ledgerLink}>
        <Text style={styles.ledgerText}>Open full ledger</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.brandPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.divider },
  heroLbl: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  heroAmt: { fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.brandPrimary, marginTop: 2 },
  heroGrid: { flexDirection: "row", marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  heroCell: { flex: 1 },
  cellLbl: { fontSize: 11, fontWeight: "700", color: colors.muted },
  cellVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  btn: { height: 48, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: spacing.md },
  btnPrimary: { flex: 1.6, backgroundColor: colors.brand },
  btnSecondary: { flex: 1, borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  btnText: { fontSize: 15, fontWeight: "800" },
  section: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.6, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { borderWidth: 1, borderColor: colors.divider, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm, backgroundColor: colors.surface },
  cardHead: { flexDirection: "row", alignItems: "center" },
  cardTitle: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, marginTop: 8 },
  lineLbl: { flex: 1, fontSize: 13, color: colors.onSurfaceSecondary },
  lineAmt: { fontFamily: monoFont, fontSize: 13, fontWeight: "700", color: colors.onSurface },
  cardFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  balText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  smallBtn: { height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: "center", backgroundColor: colors.brandTertiary },
  smallBtnText: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  empty: { alignItems: "center", paddingVertical: spacing.lg, gap: 6 },
  emptyText: { fontSize: 13, color: colors.muted },
  ledgerLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, marginTop: spacing.md, minHeight: 44 },
  ledgerText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
});
