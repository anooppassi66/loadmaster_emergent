import { StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, monoFont, radius, spacing } from "./theme";
import { formatCurrency } from "./store";

/** Shared Bhatta due summary (admin Driver page + driver dashboard):
 *  section label, two equal pending cards, total due and the selected
 *  day stats box. Display only — all numbers come from the caller. */
export function BhattaDueSummary({
  tripCount,
  tripAmount,
  expenseAmount,
  totalDue,
  dayLabel,
  day,
}: {
  tripCount: number;
  tripAmount: number;
  expenseAmount: number;
  totalDue: number;
  dayLabel: string;
  day: { total: number; pending: number; paid: number; count: number };
}) {
  return (
    <View>
      <Text style={styles.label}>DAILY BHATTA</Text>
      <View style={styles.row}>
        <View style={styles.card} testID="bhatta-due-trips">
          <Text style={styles.cardLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>PENDING TRIPS</Text>
          <Text style={styles.cardBig} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {tripCount} {tripCount === 1 ? "Trip" : "Trips"}
          </Text>
          <Text style={styles.cardDue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {formatCurrency(tripAmount)} Due
          </Text>
        </View>
        <View style={styles.card} testID="bhatta-due-expenses">
          <Text style={styles.cardLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>PENDING EXPENSES</Text>
          <Text style={styles.cardBig} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {formatCurrency(expenseAmount)}
          </Text>
          <Text style={styles.cardDue}>Due</Text>
        </View>
      </View>
      <View style={styles.total} testID="bhatta-due-total">
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.totalLabel}>TOTAL DUE</Text>
          <Text style={styles.totalSub} numberOfLines={2}>
            Trips {formatCurrency(tripAmount)} + Expenses {formatCurrency(expenseAmount)}
          </Text>
        </View>
        <Text style={styles.totalAmt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {formatCurrency(totalDue)}
        </Text>
      </View>
      <View style={styles.dayBox} testID="bhatta-selected-day">
        <Text style={styles.dayTitle}>Selected day  {dayLabel}</Text>
        <View style={styles.dayStats}>
          <DayStat label="Total" value={formatCurrency(day.total)} />
          <DayStat label="Pending" value={formatCurrency(day.pending)} color="#B45309" />
          <DayStat label="Paid" value={formatCurrency(day.paid)} color={colors.success} />
          {day.count > 0 ? <DayStat label="Loads" value={String(day.count)} /> : null}
        </View>
      </View>
    </View>
  );
}

function DayStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.dayStat}>
      <Text style={styles.dayStatLabel}>{label}</Text>
      <Text style={[styles.dayStatValue, color ? { color } : null]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  row: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  card: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 84,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 2,
  },
  cardLabel: { fontSize: 12, fontWeight: "900", color: "#92400E", letterSpacing: 0.5 },
  cardBig: { fontFamily: monoFont, fontSize: 15, fontWeight: "900", color: colors.onSurface, marginTop: 2 },
  cardDue: { fontSize: 12, fontWeight: "800", color: "#B45309" },
  total: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: "#FECACA",
    backgroundColor: "#FEF2F2",
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  totalLabel: { fontSize: 12, fontWeight: "900", color: colors.error, letterSpacing: 0.5 },
  totalSub: { fontSize: 12, fontWeight: "700", color: colors.muted, marginTop: 2, lineHeight: 15 },
  totalAmt: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "900",
    color: colors.error,
    maxWidth: "50%",
    textAlign: "right",
  },
  dayBox: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  dayTitle: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.sm },
  dayStats: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  dayStat: { flexGrow: 1, minWidth: 64 },
  dayStatLabel: { fontSize: 12, fontWeight: "700", color: colors.muted },
  dayStatValue: { fontFamily: monoFont, fontSize: 13, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
});
