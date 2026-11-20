import { Pressable, StyleSheet, View } from "react-native";
import { formatDate } from "./dateFormat";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import type { DebitStatus } from "./ledgerStatus";
import { formatInvNo, isDraftInvoice } from "./store";
import type { QuoteRecord } from "./types";
import { colors, monoFont, radius, spacing } from "./theme";

type Props = {
  rec: QuoteRecord;
  ps?: DebitStatus;
  ewbColor?: string | null;
  /** Active credit notes against this invoice (₹). */
  creditAmt?: number;
  onCreditPress?: () => void;
  /** Long-press — open the actions menu without leaving the page. */
  onLongPress?: () => void;
  onPress: () => void;
};

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
// "OVERDUE BY 5 DAYS" → "5 days"; "DUE IN 3 DAYS" → "Due in 3 days"
const overdueDays = (label: string) => label.replace(/^OVERDUE BY /, "").toLowerCase();
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Compact 2-line invoice row (Zoho list style):
 *  Customer ............ ₹Amount
 *  INV-108 · 19 Nov      [status badge]
 *  (optional) .......... Paid ₹2,000 */
export function InvoiceListRow({ rec, ps, ewbColor, creditAmt = 0, onCreditPress, onLongPress, onPress }: Props) {
  const draft = !rec.voided && isDraftInvoice(rec);
  const total = Number(rec.total) || 0;
  const due = ps && ps.due > 0.5 && !rec.voided ? ps.due : 0;
  const paid = ps && !rec.voided ? ps.paid : 0;
  const part = due > 0 && paid > 0.5;
  const status = rec.voided
    ? { label: "Void", fg: colors.muted, bg: colors.surfaceTertiary, bar: colors.border }
    : draft
      ? { label: "Draft", fg: colors.onSurfaceSecondary, bg: colors.surfaceTertiary, bar: colors.border }
      : ps
        ? ps.tone === "paid"
          ? { label: "Paid", fg: colors.successStrong, bg: colors.successBg, bar: colors.success }
          : ps.tone === "overdue"
            ? {
                label: part ? `Overdue · Due ${rs(due)}` : `Overdue · ${overdueDays(ps.label)}`,
                fg: colors.error,
                bg: colors.errorBg,
                bar: colors.error,
              }
            : ps.tone === "partial"
              ? { label: `Partial · Due ${rs(due)}`, fg: colors.warningStrong, bg: colors.warningBg, bar: colors.warning }
              : { label: sentence(ps.label), fg: colors.onSurfaceSecondary, bg: colors.surfaceTertiary, bar: colors.border }
        : rec.status === "paid"
          ? { label: "Paid", fg: colors.successStrong, bg: colors.successBg, bar: colors.success }
          : { label: "Unpaid", fg: colors.warningStrong, bg: colors.warningBg, bar: colors.warning };
  return (
    <Pressable
      testID={`qh-row-${rec.id}`}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [
        styles.row,
        { borderLeftColor: status.bar },
        pressed && { backgroundColor: colors.surfaceSecondary },
      ]}
      accessibilityRole="button"
    >
      <View style={styles.line}>
        <Text style={styles.cust} numberOfLines={1}>
          {rec.billToName || "—"}
        </Text>
        <Text
          testID={`qh-amount-${rec.id}`}
          style={[styles.amount, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
          numberOfLines={1}
        >
          {rs(total)}
        </Text>
      </View>
      <View style={styles.line}>
        <Text style={styles.meta} numberOfLines={1}>
          <Text testID={`qh-number-${rec.id}`} style={styles.meta}>{formatInvNo(rec.number)}</Text>
          {rec.date ? ` · ${formatDate(rec.date)}` : ""}
        </Text>
        <View style={styles.tags}>
          {rec.billOfSupply ? (
            <View style={styles.outlineBadge}>
              <Text style={styles.outlineText}>BOS</Text>
            </View>
          ) : null}
          {ewbColor ? <Ionicons testID={`qh-ewb-chip-${rec.id}`} name="car-outline" size={15} color={ewbColor} /> : null}
          <View style={[styles.statusBadge, { backgroundColor: status.bg }]}>
            <Text testID={`qh-status-${rec.id}`} style={[styles.statusText, { color: status.fg }]} numberOfLines={1}>
              {status.label}
            </Text>
          </View>
        </View>
      </View>
      {part || (creditAmt > 0 && !rec.voided) ? (
        <View style={[styles.line, { justifyContent: "flex-end" }]}>
          {creditAmt > 0 && !rec.voided ? (
            <Pressable
              testID={`qh-cn-${rec.id}`}
              onPress={onCreditPress}
              hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
              style={styles.outlineBadge}
            >
              <Text style={styles.outlineText}>Credit Note {rs(creditAmt)}</Text>
            </Pressable>
          ) : null}
          {part ? (
            <Text style={styles.paidText} testID={`qh-paid-${rec.id}`} numberOfLines={1}>
              Paid {rs(paid)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 6,
    paddingVertical: 12,
    paddingLeft: spacing.lg - 3,
    paddingRight: spacing.lg,
    minHeight: 64,
    backgroundColor: colors.surface,
    borderLeftWidth: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  cust: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  amount: { fontFamily: monoFont, fontSize: 15, fontWeight: "800", color: colors.onSurface },
  meta: { flexShrink: 1, minWidth: 96, fontSize: 12.5, color: colors.muted, fontWeight: "500" },
  tags: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6, flexShrink: 1, minWidth: 0 },
  statusBadge: { flexShrink: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  statusText: { fontSize: 11.5, fontWeight: "700" },
  outlineBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  outlineText: { fontSize: 10.5, fontWeight: "700", color: colors.onSurfaceSecondary },
  paidText: { fontSize: 11.5, fontWeight: "600", color: colors.muted },
});
