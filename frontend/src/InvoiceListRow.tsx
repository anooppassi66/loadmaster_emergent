import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import type { DebitStatus } from "./ledgerStatus";
import { formatCurrency, formatInvNo, isDraftInvoice } from "./store";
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => {
  const [y, m, d] = (iso || "").split("-").map(Number);
  if (!y || !m || !d) return iso || "";
  return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
};
// "OVERDUE BY 5 DAYS" → "Overdue by 5 days"
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Compact 2-line invoice row (Zoho list style):
 *  Customer ............ ₹Amount
 *  INV-108 · 19 Nov  [BOS] [status]  ⋮ */
export function InvoiceListRow({ rec, ps, ewbColor, creditAmt = 0, onCreditPress, onMore, onPress }: Props) {
  const draft = !rec.voided && isDraftInvoice(rec);
  const total = Number(rec.total) || 0;
  const due = ps && ps.due > 0.5 && !rec.voided ? ps.due : 0;
  const status = rec.voided
    ? { label: "Void", fg: colors.muted, bg: colors.surfaceTertiary }
    : draft
      ? { label: "Draft", fg: colors.onSurfaceSecondary, bg: colors.surfaceTertiary }
      : ps
        ? ps.tone === "paid"
          ? { label: "Paid", fg: colors.successStrong, bg: colors.successBg }
          : ps.tone === "overdue"
            ? { label: due > 0 && Math.abs(due - total) > 0.5 ? `Overdue · ${formatCurrency(due)}` : sentence(ps.label), fg: colors.error, bg: colors.errorBg }
            : ps.tone === "partial"
              ? { label: `Due ${formatCurrency(due)}`, fg: colors.warningStrong, bg: colors.warningBg }
              : { label: sentence(ps.label), fg: colors.brandPrimary, bg: colors.brandTertiary }
        : rec.status === "paid"
          ? { label: "Paid", fg: colors.successStrong, bg: colors.successBg }
          : { label: "Unpaid", fg: colors.warningStrong, bg: colors.warningBg };
  // Separate due figure only when it differs from the total (part payment
  // or credit note) and the chip doesn't already say it.
  const showDue = due > 0 && Math.abs(due - total) > 0.5 && ps?.tone !== "partial" && ps?.tone !== "overdue";
  return (
    <Pressable
      testID={`qh-row-${rec.id}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
      accessibilityRole="button"
    >
      <View style={styles.main}>
        <View style={styles.line}>
          <Text style={styles.cust} numberOfLines={1}>
            {rec.billToName || "—"}
          </Text>
          <Text
            style={[styles.amount, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
            numberOfLines={1}
          >
            {formatCurrency(total)}
          </Text>
        </View>
        <View style={styles.line}>
          <Text style={styles.meta} numberOfLines={1}>
            <Text testID={`qh-number-${rec.id}`} style={styles.meta}>{formatInvNo(rec.number)}</Text>
            {` · ${shortDate(rec.date)}`}
          </Text>
          <View style={styles.tags}>
            {rec.billOfSupply ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>BOS</Text>
              </View>
            ) : null}
            {ewbColor ? <Ionicons testID={`qh-ewb-chip-${rec.id}`} name="car-outline" size={15} color={ewbColor} /> : null}
            {creditAmt > 0 && !rec.voided ? (
              <Pressable testID={`qh-cn-${rec.id}`} onPress={onCreditPress} hitSlop={{ top: 13, bottom: 13, left: 6, right: 6 }} style={styles.cnPill}>
                <Text style={styles.cnText} numberOfLines={1}>CN</Text>
              </Pressable>
            ) : null}
            {showDue ? (
              <Text style={styles.due} numberOfLines={1} testID={`qh-due-${rec.id}`}>
                Due {formatCurrency(due)}
              </Text>
            ) : null}
            <Text testID={`qh-status-${rec.id}`} style={[styles.statusText, { color: status.fg }]} numberOfLines={1}>
              {status.label}
            </Text>
          </View>
        </View>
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
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    minHeight: 64,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  main: { flex: 1, minWidth: 0, gap: 6 },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  cust: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "800", color: colors.onSurface },
  amount: { fontSize: 15, fontWeight: "900", color: colors.onSurface },
  meta: { flexShrink: 1, minWidth: 96, fontSize: 12.5, color: colors.onSurfaceSecondary, fontWeight: "500" },
  tags: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6, flexShrink: 1, minWidth: 0 },
  statusText: { flexShrink: 1, fontSize: 12, fontWeight: "700", textAlign: "right" },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.brandTertiary },
  badgeText: { fontSize: 10, fontWeight: "800", color: colors.brandPrimary },
  due: { fontSize: 11.5, color: colors.onSurfaceSecondary, fontWeight: "700" },
  cnPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: colors.errorBg },
  cnText: { fontSize: 11, fontWeight: "800", color: colors.error },
  moreBtn: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
});
