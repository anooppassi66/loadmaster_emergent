import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { apiSubPaymentsSummary, apiSubscriptionRevenue, type RevenueMonth, type SubPaymentSummary } from "./api";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const label = (k: string) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;

/** Super Admin: subscription income per month (last 6 months). */
export function PlatformRevenueCard({ refreshKey }: { refreshKey?: number }) {
  const [rows, setRows] = useState<RevenueMonth[] | null>(null);
  const [sum, setSum] = useState<SubPaymentSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const router = useRouter();

  useEffect(() => {
    apiSubscriptionRevenue(6)
      .then((r) => {
        setRows(r.months);
        setFailed(false);
      })
      .catch(() => setFailed(true));
    apiSubPaymentsSummary().then(setSum).catch(() => {});
  }, [refreshKey]);

  const current = rows?.[rows.length - 1];
  const sixTotal = (rows || []).reduce((s, r) => s + r.total, 0);
  const max = Math.max(1, ...(rows || []).map((r) => r.total));

  return (
    <View style={styles.card} testID="sa-revenue-card">
      <View style={styles.head}>
        <Ionicons name="cash-outline" size={18} color={colors.success} />
        <Text style={styles.title}>Subscription Income</Text>
      </View>
      {sum ? (
        <View style={styles.tiles}>
          {([
            { key: "", label: "Total Income", value: rupees(sum.total), icon: "wallet-outline", tone: colors.brandPrimary, sub: "Received + Pending" },
            { key: "paid", label: "Received", value: rupees(sum.received), icon: "checkmark-circle-outline", tone: colors.success, sub: `${sum.receivedCount} payment${sum.receivedCount === 1 ? "" : "s"}` },
            { key: "pending", label: "Pending", value: rupees(sum.pending), icon: "time-outline", tone: colors.warningStrong, sub: `${sum.pendingCount} to collect` },
            { key: "active", label: "Active Subs", value: String(sum.activeSubscriptions), icon: "people-outline", tone: colors.brandPrimary, sub: "Plans running now" },
          ] as const).map((t) => (
            <Pressable
              key={t.label}
              testID={`sa-income-${t.key || "total"}`}
              onPress={() =>
                router.push((t.key === "active" ? "/users" : `/payments${t.key ? `?status=${t.key}` : ""}`) as any)
              }
              style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.tileHead}>
                <Ionicons name={t.icon} size={14} color={t.tone} />
                <Text style={styles.tileLabel}>{t.label}</Text>
              </View>
              <Text style={[styles.tileValue, { color: t.tone }]} numberOfLines={1}>{t.value}</Text>
              <Text style={styles.muted} numberOfLines={1}>{t.sub}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {sum && sum.refunded > 0 ? (
        <Text style={[styles.muted, { marginBottom: spacing.sm }]}>Refunds deducted: {rupees(sum.refunded)}</Text>
      ) : null}
      {failed ? (
        <Text style={styles.muted}>Couldn&apos;t load income. Check your internet.</Text>
      ) : !rows ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginVertical: spacing.md }} />
      ) : (
        <>
          <View style={styles.statsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.statLabel}>Received this month</Text>
              <Text style={styles.statValue} testID="sa-revenue-month">
                {rupees(current?.total || 0)}
              </Text>
              <Text style={styles.muted}>
                {current?.count || 0} payment{current?.count === 1 ? "" : "s"} received
              </Text>
            </View>
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={styles.statLabel}>Last 6 months</Text>
              <Text style={styles.statValue} testID="sa-revenue-total">{rupees(sixTotal)}</Text>
            </View>
          </View>
          {rows.map((r) => (
            <View key={r.month} style={styles.barRow} testID={`sa-revenue-${r.month}`}>
              <Text style={styles.barLabel}>{label(r.month)}</Text>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${(Math.max(0, r.total) / max) * 100}%` }]} />
              </View>
              <Text style={styles.barValue}>{rupees(r.total)}</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  title: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  statsRow: { flexDirection: "row", marginBottom: spacing.sm },
  statLabel: { fontSize: 12, color: colors.muted, fontWeight: "700" },
  statValue: { fontSize: 20, fontWeight: "900", color: colors.onSurface, marginTop: 2 },
  muted: { fontSize: 12, color: colors.muted },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  tile: {
    width: "48%",
    flexGrow: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  tileHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  tileLabel: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  tileValue: { fontSize: 18, fontWeight: "900", marginTop: 4 },
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 6 },
  barLabel: { width: 52, fontSize: 12, color: colors.onSurfaceSecondary, fontWeight: "700" },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surfaceSecondary, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.success },
  barValue: { width: 76, textAlign: "right", fontSize: 12, color: colors.onSurface, fontWeight: "700" },
});
