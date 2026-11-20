import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import type { DebitStatus } from "./ledgerStatus";
import { fmtTime, toDate } from "./dateFormat";
import { useSafeAreaInsets } from "./safeArea";
import { formatCurrency, formatDate, formatInvNo, isDraftInvoice } from "./store";
import type { Payment, QuoteRecord } from "./types";
import { colors, radius, spacing } from "./theme";

type Props = {
  inv: QuoteRecord | null;
  status?: DebitStatus;
  payments: Payment[];
  onClose: () => void;
  onRecordPayment: () => void;
  onEdit: () => void;
};

/** "19 Nov 2026 · 6:30 PM" — payment day + time it was recorded. */
function payWhen(p: Payment): string {
  const day = formatDate(p.date);
  const t = toDate(p.createdAt);
  return t ? `${day} · ${fmtTime(t)}` : day;
}

const toneColor = (t?: DebitStatus["tone"]) =>
  t === "paid" ? colors.success : t === "overdue" ? colors.error : t === "partial" ? colors.brandPrimary : colors.warningStrong;

/** Invoice Summary bottom sheet — opened from the Invoices page on the customer's ledger. */
export function InvoiceSummarySheet({ inv, status, payments, onClose, onRecordPayment, onEdit }: Props) {
  const insets = useSafeAreaInsets();
  if (!inv) return null;
  const total = Number(inv.total) || 0;
  const linked = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  // Same oldest-first allocation as the ledger: paid = linked + general payments.
  const received = inv.voided ? 0 : status ? status.paid : Math.min(linked, total);
  const general = Math.max(0, received - linked);
  const due = inv.voided ? 0 : status ? status.due : Math.max(0, total - received);
  const label = inv.voided ? "VOID" : isDraftInvoice(inv) ? "DRAFT" : status?.label || (due > 0.5 ? "UNPAID" : "PAID");
  const isPaid = !inv.voided && !isDraftInvoice(inv) && due < 0.5;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View testID="inv-summary-sheet" style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm) }]}>
        <View style={styles.grabber} />
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>
              {formatInvNo(inv.number)} · {inv.billOfSupply ? "Bill of Supply" : "Tax Invoice"}
            </Text>
            <Text style={styles.cust} numberOfLines={2}>{(inv.billToName || "").toUpperCase()}</Text>
            <Text style={styles.meta}>
              {formatDate(inv.date + "T00:00:00")}
              {inv.dueDate ? ` · Due ${formatDate(inv.dueDate.slice(0, 10) + "T00:00:00")}` : ""}
            </Text>
          </View>
          <Pressable testID="inv-summary-close" onPress={onClose} hitSlop={10} style={styles.close}>
            <Ionicons name="close" size={22} color={colors.muted} />
          </Pressable>
        </View>
        <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ paddingBottom: spacing.sm }}>
          <Line label="Invoice Amount" value={formatCurrency(total)} strike={!!inv.voided} />
          <Line label="Received / Credited" value={formatCurrency(received)} color={colors.success} />
          <Line label="Balance Due" value={formatCurrency(due)} bold color={due > 0.5 ? colors.error : colors.onSurface} />
          <Text testID="inv-summary-status" style={[styles.status, { color: inv.voided ? colors.muted : toneColor(status?.tone) }]}>
            {label}
          </Text>
          <Text style={styles.section}>PAYMENTS</Text>
          {payments.length === 0 && general < 0.5 ? (
            <Text style={styles.meta}>No payments recorded against this invoice yet.</Text>
          ) : (
            payments.map((p) => (
              <View key={p.id} style={styles.payRow}>
                <Text style={styles.payText} numberOfLines={1}>
                  {payWhen(p)} · {p.method || "Payment"}
                </Text>
                <Text style={styles.payAmt}>{formatCurrency(Number(p.amount) || 0)}</Text>
              </View>
            ))
          )}
          {general >= 0.5 ? (
            <View style={styles.payRow} testID="inv-summary-general">
              <Text style={styles.payText} numberOfLines={2}>{"From customer's general payments (oldest bills first)"}</Text>
              <Text style={styles.payAmt}>{formatCurrency(general)}</Text>
            </View>
          ) : null}
        </ScrollView>
        <View style={styles.actions}>
          {!isPaid && !inv.voided && !isDraftInvoice(inv) ? (
            <Pressable testID="inv-summary-pay" onPress={onRecordPayment} style={[styles.btn, styles.btnPrimary]}>
              <Ionicons name="cash-outline" size={17} color={colors.onBrandPrimary} />
              <Text style={styles.btnPrimaryText}>Record Payment</Text>
            </Pressable>
          ) : null}
          {!inv.voided ? (
            <Pressable testID="inv-summary-edit" onPress={onEdit} style={[styles.btn, styles.btnGhost]}>
              <Ionicons name="create-outline" size={17} color={colors.brandPrimary} />
              <Text style={styles.btnGhostText}>Edit Invoice</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function Line({ label, value, bold, color, strike }: { label: string; value: string; bold?: boolean; color?: string; strike?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, bold && { fontWeight: "800", color: colors.onSurface }]}>{label}</Text>
      <Text style={[styles.lineValue, bold && { fontWeight: "900" }, color ? { color } : null, strike && { textDecorationLine: "line-through" }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.sm },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  title: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  cust: { fontSize: 16, fontWeight: "900", color: colors.onSurface, marginTop: 2 },
  meta: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7 },
  lineLabel: { fontSize: 14, color: colors.onSurfaceSecondary, fontWeight: "600" },
  lineValue: { fontSize: 14, color: colors.onSurface, fontWeight: "700" },
  status: { fontSize: 12.5, fontWeight: "900", letterSpacing: 0.3, marginTop: 4 },
  section: { fontSize: 11.5, fontWeight: "800", color: colors.muted, letterSpacing: 0.5, marginTop: spacing.md, marginBottom: 4 },
  payRow: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  payText: { flex: 1, fontSize: 13, color: colors.onSurfaceSecondary },
  payAmt: { fontSize: 13, fontWeight: "800", color: colors.success },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1, minHeight: 40, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnPrimary: { backgroundColor: colors.brandPrimary },
  btnPrimaryText: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  btnGhost: { borderWidth: 1, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  btnGhostText: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
});
