import { Pressable, StyleSheet, View } from "react-native";
import { formatDate } from "./dateFormat";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import type { DebitStatus } from "./ledgerStatus";
import { formatInvNo, isDraftInvoice } from "./store";
import type { QuoteRecord } from "./types";
import { colors, monoFont, spacing } from "./theme";

type Props = {
  rec: QuoteRecord;
  ps?: DebitStatus;
  /** ⋮ (and long-press) — open the actions menu without leaving the page. */
  onMore?: () => void;
  onPress: () => void;
};

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Zoho Books style 2-line invoice row:
 *  Customer ................ ₹Amount  ⋮
 *  INV-107 · 19 Nov 2026 .... OVERDUE · ₹35,336 due */
export function InvoiceListRow({ rec, ps, onMore, onPress }: Props) {
  const draft = !rec.voided && isDraftInvoice(rec);
  const total = Number(rec.total) || 0;
  const due = ps && ps.due > 0.5 && !rec.voided ? ps.due : 0;
  const settled = ps ? ps.tone === "paid" : rec.status === "paid";
  // Zoho style: full status sentence on its own line, "Due: ₹x" under the amount.
  const status = rec.voided
    ? { label: "VOID", fg: colors.muted }
    : draft
      ? { label: "DRAFT", fg: colors.muted }
      : ps
        ? ps.tone === "paid"
          ? { label: "PAID", fg: colors.success }
          : ps.tone === "overdue"
            ? { label: ps.label, fg: colors.error }
            : ps.tone === "partial"
              ? { label: "PARTIALLY PAID", fg: colors.warningStrong }
              : { label: ps.label, fg: colors.brandPrimary }
        : rec.status === "paid"
          ? { label: "PAID", fg: colors.success }
          : { label: "UNPAID", fg: colors.warningStrong };
  const showDue = !rec.voided && !draft && !settled && due > 0;
  return (
    <Pressable
      testID={`qh-row-${rec.id}`}
      onPress={onPress}
      onLongPress={onMore}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
      accessibilityRole="button"
    >
      <View style={styles.left}>
        <Text style={styles.cust} numberOfLines={2}>
          {rec.billToName || "—"}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {rec.date ? `${formatDate(rec.date)}  •  ` : ""}
          <Text testID={`qh-number-${rec.id}`} style={styles.meta}>{formatInvNo(rec.number)}</Text>
        </Text>
        <Text testID={`qh-status-${rec.id}`} style={[styles.status, { color: status.fg }]} numberOfLines={1}>
          {status.label}
        </Text>
      </View>
      <View style={styles.right}>
        <Text
          testID={`qh-amount-${rec.id}`}
          style={[styles.amount, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
          numberOfLines={1}
        >
          {rs(total)}
        </Text>
        {showDue ? (
          <Text style={styles.due} numberOfLines={1} testID={`qh-due-${rec.id}`}>
            Due: {rs(due)}
          </Text>
        ) : null}
      </View>
      {onMore ? (
        <Pressable
          testID={`qh-more-btn-${rec.id}`}
          onPress={onMore}
          hitSlop={6}
          style={styles.moreBtn}
          accessibilityLabel="More actions"
        >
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
    gap: spacing.sm,
    paddingTop: 14,
    paddingBottom: 14,
    paddingLeft: spacing.lg,
    paddingRight: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  left: { flex: 1, minWidth: 0, gap: 4 },
  right: { alignItems: "flex-end", gap: 4, maxWidth: "42%" },
  cust: { fontSize: 15, fontWeight: "600", color: colors.onSurface, lineHeight: 20 },
  meta: { fontSize: 13, color: colors.muted },
  status: { fontSize: 12.5, fontWeight: "700", letterSpacing: 0.3, marginTop: 2 },
  amount: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, lineHeight: 20 },
  due: { fontSize: 12.5, color: colors.onSurfaceSecondary },
  moreBtn: { width: 36, height: 36, marginTop: -8, alignItems: "center", justifyContent: "center" },
});
