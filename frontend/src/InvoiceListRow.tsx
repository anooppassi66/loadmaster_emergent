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
  const showDue = due > 0 && Math.abs(due - total) > 0.5;
  const status = rec.voided
    ? { label: "VOID", fg: colors.muted }
    : draft
      ? { label: "DRAFT", fg: colors.muted }
      : ps
        ? ps.tone === "paid"
          ? { label: "PAID", fg: colors.success }
          : ps.tone === "overdue"
            ? { label: "OVERDUE", fg: colors.error }
            : ps.tone === "partial"
              ? { label: "PARTIAL", fg: colors.warningStrong }
              : { label: ps.label, fg: colors.onSurfaceSecondary }
        : rec.status === "paid"
          ? { label: "PAID", fg: colors.success }
          : { label: "UNPAID", fg: colors.warningStrong };
  return (
    <Pressable
      testID={`qh-row-${rec.id}`}
      onPress={onPress}
      onLongPress={onMore}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
      accessibilityRole="button"
    >
      <View style={styles.main}>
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
          <Text testID={`qh-status-${rec.id}`} style={[styles.status, { color: status.fg }]} numberOfLines={1}>
            {status.label}
            {showDue ? <Text style={styles.dueText}>{` · ${rs(due)} due`}</Text> : null}
          </Text>
        </View>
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
    alignItems: "center",
    paddingVertical: 12,
    paddingLeft: spacing.lg,
    paddingRight: 4,
    minHeight: 60,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  main: { flex: 1, minWidth: 0, gap: 4 },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  cust: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  amount: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  meta: { flexShrink: 1, minWidth: 96, fontSize: 12.5, color: colors.muted },
  status: { flexShrink: 1, fontSize: 11, fontWeight: "700", letterSpacing: 0.4, textAlign: "right" },
  dueText: { fontSize: 11, fontWeight: "600", letterSpacing: 0, color: colors.onSurfaceSecondary },
  moreBtn: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
});
