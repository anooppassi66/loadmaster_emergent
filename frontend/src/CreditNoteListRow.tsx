import { Pressable, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { CREDIT_REASONS, formatCurrency, formatDate, formatInvNo } from "./store";
import type { CreditNote } from "./types";
import { colors, spacing } from "./theme";

/** Zoho-style flat credit note row (Invoices → Filter → Credit Notes). */
export function CreditNoteListRow({ cn, onPress }: { cn: CreditNote; onPress: () => void }) {
  const off = cn.status === "cancelled";
  return (
    <Pressable
      testID={`qh-cn-row-${cn.id}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
      accessibilityRole="button"
    >
      <View style={styles.left}>
        <Text style={styles.cust}>{(cn.billToName || "—").toUpperCase()}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDate(cn.date + "T00:00:00")} • {cn.number}
        </Text>
        <Text style={[styles.status, { color: off ? colors.muted : colors.error }]} numberOfLines={1}>
          {off ? "CANCELLED" : "CREDIT NOTE"} · {CREDIT_REASONS[cn.reason] || "Credit"}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, off && { textDecorationLine: "line-through", color: colors.muted }]} numberOfLines={1} adjustsFontSizeToFit>
          {formatCurrency(Number(cn.total) || 0)}
        </Text>
        {cn.invoiceNumber ? (
          <Text style={styles.meta} numberOfLines={1}>
            Against {formatInvNo(cn.invoiceNumber)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    minHeight: 72,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  left: { flex: 1, minWidth: 0, gap: 3 },
  cust: { fontSize: 15, fontWeight: "800", color: colors.onSurface, letterSpacing: 0.2 },
  meta: { fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "500" },
  status: { fontSize: 12, fontWeight: "800", letterSpacing: 0.3, marginTop: 1 },
  right: { alignItems: "flex-end", maxWidth: "42%", flexShrink: 0, gap: 4 },
  amount: { fontSize: 15, fontWeight: "900", color: colors.error },
});
