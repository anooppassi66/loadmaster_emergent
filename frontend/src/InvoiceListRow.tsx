import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import type { DebitStatus } from "./ledgerStatus";
import { formatCurrency, formatDate, formatInvNo, isDraftInvoice } from "./store";
import type { QuoteRecord } from "./types";
import { colors, spacing } from "./theme";

type Props = {
  rec: QuoteRecord;
  ps?: DebitStatus;
  ewbColor?: string | null;
  /** Active credit notes against this invoice (₹). */
  creditAmt?: number;
  onCreditPress?: () => void;
  /** ⋮ — open the actions menu without leaving the page. */
  onMore?: () => void;
  onPress: () => void;
};

/** Zoho-style flat invoice row: customer · date • number · status | amount · due. */
export function InvoiceListRow({ rec, ps, ewbColor, creditAmt = 0, onCreditPress, onMore, onPress }: Props) {
  const draft = !rec.voided && isDraftInvoice(rec);
  const status = rec.voided
    ? { label: "VOID", color: colors.muted }
    : draft
      ? { label: "DRAFT", color: colors.muted }
      : ps
        ? {
            label: ps.label,
            color:
              ps.tone === "paid"
                ? colors.success
                : ps.tone === "overdue"
                  ? colors.error
                  : ps.tone === "partial"
                    ? colors.brandPrimary
                    : ps.tone === "due"
                      ? "#408DFB" // same as Customer Ledger STATUS_COLORS.due
                      : colors.warningStrong,
          }
        : rec.status === "paid"
          ? { label: "PAID", color: colors.success }
          : { label: "UNPAID", color: colors.warningStrong };
  const due = ps && ps.due > 0.5 && !rec.voided ? ps.due : 0;
  return (
    <Pressable
      testID={`qh-row-${rec.id}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
      accessibilityRole="button"
    >
      <View style={styles.left}>
        <Text style={styles.cust}>
          {(rec.billToName || "—").toUpperCase()}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {formatDate(rec.date + "T00:00:00")} • <Text testID={`qh-number-${rec.id}`} style={styles.meta}>{formatInvNo(rec.number)}</Text>
        </Text>
        <View style={styles.statusRow}>
          <Text testID={`qh-status-${rec.id}`} style={[styles.status, { color: status.color }]} numberOfLines={1}>
            {status.label}
          </Text>
          {rec.billOfSupply ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>BOS</Text>
            </View>
          ) : null}
          {ewbColor ? <Ionicons testID={`qh-ewb-chip-${rec.id}`} name="car-outline" size={15} color={ewbColor} /> : null}
        </View>
      </View>
      <View style={styles.right}>
        <Text
          style={[styles.amount, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {formatCurrency(Number(rec.total) || 0)}
        </Text>
        {creditAmt > 0 && !rec.voided ? (
          <Pressable testID={`qh-cn-${rec.id}`} onPress={onCreditPress} hitSlop={8} style={styles.cnPill}>
            <Text style={styles.cnText} numberOfLines={1}>CN −{formatCurrency(creditAmt)}</Text>
          </Pressable>
        ) : null}
        {due > 0 ? (
          <Text style={styles.due} numberOfLines={1} testID={`qh-due-${rec.id}`}>
            Due: {formatCurrency(due)}
          </Text>
        ) : null}
      </View>
      {onMore ? (
        <Pressable testID={`qh-more-btn-${rec.id}`} onPress={onMore} hitSlop={6} style={styles.moreBtn} accessibilityLabel="More actions">
          <Ionicons name="ellipsis-vertical" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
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
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 1 },
  status: { fontSize: 12, fontWeight: "800", letterSpacing: 0.3, flexShrink: 1 },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.brandTertiary },
  badgeText: { fontSize: 10, fontWeight: "800", color: colors.brandPrimary },
  right: { alignItems: "flex-end", maxWidth: "42%", flexShrink: 0, gap: 4 },
  amount: { fontSize: 15, fontWeight: "900", color: colors.onSurface },
  due: { fontSize: 12.5, color: colors.onSurfaceSecondary, fontWeight: "600" },
  cnPill: { paddingHorizontal: 8, paddingVertical: 4, minHeight: 26, justifyContent: "center", borderRadius: 4, backgroundColor: colors.errorBg },
  moreBtn: { width: 32, height: 44, marginRight: -spacing.sm, alignItems: "center", justifyContent: "center" },
  cnText: { fontSize: 11.5, fontWeight: "800", color: colors.error },
});
