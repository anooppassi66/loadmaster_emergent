import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { apiSubscriptionRevenue, type RevenueMonth } from "./api";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const label = (k: string) => `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(2, 4)}`;

/** Super Admin: subscription income per month (last 6 months). */
export function PlatformRevenueCard({ refreshKey }: { refreshKey?: number }) {
  const [rows, setRows] = useState<RevenueMonth[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    apiSubscriptionRevenue(6)
      .then((r) => {
        setRows(r.months);
        setFailed(false);
      })
      .catch(() => setFailed(true));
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
      {failed ? (
        <Text style={styles.muted}>Couldn't load income. Check your internet.</Text>
      ) : !rows ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginVertical: spacing.md }} />
      ) : (
        <>
          <View style={styles.statsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.statLabel}>This month</Text>
              <Text style={styles.statValue} testID="sa-revenue-month">
                {rupees(current?.total || 0)}
              </Text>
              <Text style={styles.muted}>
                {current?.count || 0} plan{current?.count === 1 ? "" : "s"} assigned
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
                <View style={[styles.barFill, { width: `${(r.total / max) * 100}%` }]} />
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
  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 6 },
  barLabel: { width: 52, fontSize: 12, color: colors.onSurfaceSecondary, fontWeight: "700" },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surfaceSecondary, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.success },
  barValue: { width: 76, textAlign: "right", fontSize: 12, color: colors.onSurface, fontWeight: "700" },
});
