import { useCallback, useState } from "react";
import { RequiredStar } from "../src/RequiredStar";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useAuth } from "../src/auth";
import { Modal } from "../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { useToast } from "../src/Toast";
import { colors, listCard, radius, spacing, input } from "../src/theme";
import {
  api,
  apiSubPaymentMarkPaid,
  apiSubPaymentRefund,
  apiSubPayments,
  type SubPaymentRow,
} from "../src/api";
import { dmyToIso, newPayInput, PaymentFields, type PayInput } from "../src/PaymentFields";

type OrderRow = {
  orderId: string;
  userName?: string;
  phone?: string;
  businessName?: string;
  plan?: string;
  amount?: number;
  status?: string;
  transactionId?: string | null;
  createdAt?: string;
};

type Filter = "" | "paid" | "pending" | "free" | "refunded" | "links";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "", label: "All" },
  { key: "paid", label: "Received" },
  { key: "pending", label: "Pending" },
  { key: "free", label: "Free / Trial" },
  { key: "refunded", label: "Refunded" },
  { key: "links", label: "Online Links" },
];

const d = (iso?: string | null) => {
  if (!iso) return "—";
  const s = String(iso).slice(0, 10);
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
};
const rupees = (n?: number) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;

const PAY_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  paid: { label: "Paid", fg: colors.successStrong, bg: colors.successBg },
  pending: { label: "Pending", fg: colors.warningStrong, bg: colors.warningBg },
  free: { label: "Free / Trial", fg: colors.onSurfaceTertiary, bg: colors.surfaceTertiary },
  refunded: { label: "Refunded", fg: colors.error, bg: colors.errorBg },
};
const LINK_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  activated: { label: "Paid · Active", fg: colors.successStrong, bg: colors.successBg },
  created: { label: "Awaiting payment", fg: colors.warningStrong, bg: colors.warningBg },
  cancelled: { label: "Failed", fg: colors.error, bg: colors.errorBg },
  expired: { label: "Expired link", fg: colors.error, bg: colors.errorBg },
};

/** Super Admin → Subscription Payments ledger (online + manual + trial). */
export default function PaymentsScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ status?: string }>();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>((params.status as Filter) || "");
  const [rows, setRows] = useState<SubPaymentRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [markFor, setMarkFor] = useState<SubPaymentRow | null>(null);
  const [payIn, setPayIn] = useState<PayInput>(newPayInput());
  const [refundFor, setRefundFor] = useState<SubPaymentRow | null>(null);
  const [refundAmt, setRefundAmt] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (f: Filter) => {
    setErr("");
    try {
      if (f === "links") {
        const r = await api.get<{ items: OrderRow[] }>("/billing/all-orders");
        setOrders(r.items || []);
      } else {
        const r = await apiSubPayments(f || undefined);
        setRows(r.items || []);
      }
    } catch (e: any) {
      setErr(e?.message || "Could not load payments");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (user?.role === "super_admin") load(filter);
    }, [load, filter, user?.role]),
  );

  const choose = (f: Filter) => {
    setLoading(true);
    setFilter(f);
  };

  const submitMarkPaid = async () => {
    if (!markFor) return;
    const amt = payIn.amount.trim() ? Number(payIn.amount) : Number(markFor.amountDue || 0);
    const iso = dmyToIso(payIn.date);
    if (!(amt > 0)) return toast.show("Enter the amount received", "error");
    if (!iso) return toast.show("Select the payment date", "error");
    setBusy(true);
    try {
      await apiSubPaymentMarkPaid(markFor.id, { amount: amt, date: iso, mode: payIn.mode, reference: payIn.ref.trim() || undefined });
      toast.success("Marked as paid");
      setMarkFor(null);
      load(filter);
    } catch (e: any) {
      toast.show(e?.message || "Could not update", "error");
    } finally {
      setBusy(false);
    }
  };

  const submitRefund = async () => {
    if (!refundFor) return;
    const amt = Number(refundAmt);
    if (!(amt > 0)) return toast.show("Enter the refund amount", "error");
    if (!refundReason.trim()) return toast.show("Enter a reason for the refund", "error");
    setBusy(true);
    try {
      await apiSubPaymentRefund(refundFor.id, { amount: amt, reason: refundReason.trim() });
      toast.success("Refund recorded");
      setRefundFor(null);
      load(filter);
    } catch (e: any) {
      toast.show(e?.message || "Could not record refund", "error");
    } finally {
      setBusy(false);
    }
  };

  const renderPay = ({ item }: { item: SubPaymentRow }) => {
    const st =
      item.paymentStatus === "paid" && (item.refundAmount || 0) > 0
        ? { ...PAY_STATUS.refunded, label: "Part Refunded" }
        : PAY_STATUS[item.paymentStatus] || PAY_STATUS.pending;
    const refundLeft = (item.amountPaid || 0) - (item.refundAmount || 0);
    return (
      <View style={styles.card} testID={`subpay-${item.id}`}>
        <View style={styles.top}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{item.businessName || item.userName || "—"}</Text>
            <Text style={styles.meta} numberOfLines={1}>{item.userName} · {item.phone}</Text>
          </View>
          <View style={[styles.pill, { backgroundColor: st.bg }]}>
            <Text style={[styles.pillText, { color: st.fg }]}>{st.label}</Text>
          </View>
        </View>
        <View style={styles.grid}>
          <Cell label="PLAN" value={item.planName || item.plan || "—"} />
          <Cell
            label={item.paymentStatus === "pending" ? "DUE" : item.refundAmount ? "NET RECEIVED" : "RECEIVED"}
            value={rupees(item.paymentStatus === "pending" ? item.amountDue : refundLeft)}
          />
          <Cell label="PAYMENT DATE" value={d(item.paidAt)} />
          <Cell label="MODE" value={item.paymentMode || "—"} />
        </View>
        <Text style={styles.txn} selectable>
          Ref: {item.paymentRef || "—"} · {item.source === "razorpay" ? "Online" : item.source === "auto_trial" ? "Trial" : "Manual"} {item.action} · {d(item.at)}
        </Text>
        {item.paymentNote && item.paymentStatus === "pending" ? <Text style={styles.note}>{item.paymentNote}</Text> : null}
        {item.refundAmount ? (
          <Text style={[styles.note, { color: colors.error }]}>
            Refunded {rupees(item.refundAmount)} on {d(item.refundedAt)} · {item.refundReason}
          </Text>
        ) : null}
        {item.paymentStatus === "pending" ? (
          <Pressable
            testID={`subpay-markpaid-${item.id}`}
            onPress={() => {
              setPayIn({ ...newPayInput(), amount: String(Math.round(item.amountDue || 0)) });
              setMarkFor(item);
            }}
            style={({ pressed }) => [styles.actBtn, styles.actPrimary, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.actPrimaryText}>Mark as Paid</Text>
          </Pressable>
        ) : item.paymentStatus === "paid" && refundLeft > 0 ? (
          <Pressable
            testID={`subpay-refund-${item.id}`}
            onPress={() => {
              setRefundAmt(String(Math.round(refundLeft)));
              setRefundReason("");
              setRefundFor(item);
            }}
            style={({ pressed }) => [styles.actBtn, styles.actDanger, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.actDangerText}>Refund</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  const renderOrder = ({ item }: { item: OrderRow }) => {
    const st = LINK_STATUS[item.status || ""] || LINK_STATUS.created;
    return (
      <View style={styles.card} testID={`payment-${item.orderId}`}>
        <View style={styles.top}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{item.businessName || item.userName || "—"}</Text>
            <Text style={styles.meta} numberOfLines={1}>{item.userName} · {item.phone}</Text>
          </View>
          <View style={[styles.pill, { backgroundColor: st.bg }]}>
            <Text style={[styles.pillText, { color: st.fg }]}>{st.label}</Text>
          </View>
        </View>
        <View style={styles.grid}>
          <Cell label="PLAN" value={item.plan || "—"} />
          <Cell label="AMOUNT" value={rupees(item.amount)} />
        </View>
        <Text style={styles.txn} selectable>Txn ID: {item.transactionId || "—"} · {d(item.createdAt)}</Text>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      {user && user.role !== "super_admin" ? <Redirect href={"/received-payments" as any} /> : null}
      <ScreenHeader title="Subscription Payments" subtitle="Online, manual & trial — one ledger" />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <Pressable
                key={f.key || "all"}
                testID={`subpay-filter-${f.key || "all"}`}
                onPress={() => choose(f.key)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {loading ? (
        <ActivityIndicator style={{ marginTop: spacing.xl }} color={colors.brandPrimary} />
      ) : filter === "links" ? (
        <FlatList
          data={orders}
          keyExtractor={(r) => r.orderId}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(filter)} />}
          ListEmptyComponent={<Text style={styles.empty}>{err || "No online payment links yet."}</Text>}
          renderItem={renderOrder}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => load(filter)} />}
          ListEmptyComponent={<Text style={styles.empty}>{err || "No payments here yet."}</Text>}
          renderItem={renderPay}
        />
      )}

      <Modal avoidKeyboard transparent visible={!!markFor} animationType="slide" onRequestClose={() => setMarkFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setMarkFor(null)} />
        <View style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm) }]} testID="subpay-mark-sheet">
          <Text style={styles.sheetTitle}>Mark as Paid</Text>
          <Text style={styles.meta}>{markFor?.businessName || markFor?.userName} · {markFor?.planName}</Text>
          <View style={{ height: spacing.sm }} />
          <PaymentFields paidOnly testIDPrefix="mark" value={payIn} onChange={setPayIn} price={markFor?.amountDue} />
          <Pressable
            testID="subpay-mark-save"
            disabled={busy}
            onPress={submitMarkPaid}
            style={({ pressed }) => [styles.actBtn, styles.actPrimary, (pressed || busy) && { opacity: 0.85 }]}
          >
            <Text style={styles.actPrimaryText}>Save Payment</Text>
          </Pressable>
        </View>
      </Modal>

      <Modal avoidKeyboard transparent visible={!!refundFor} animationType="slide" onRequestClose={() => setRefundFor(null)}>
        <Pressable style={styles.backdrop} onPress={() => setRefundFor(null)} />
        <View style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm) }]} testID="subpay-refund-sheet">
          <Text style={styles.sheetTitle}>Refund Payment</Text>
          <Text style={styles.meta}>
            Received {rupees(refundFor?.amountPaid)} · the plan keeps running until its expiry
          </Text>
          <Text style={styles.small}>Refund Amount (₹)</Text>
          <TextInput
            testID="subpay-refund-amount"
            value={refundAmt}
            onChangeText={(t) => setRefundAmt(t.replace(/[^\d.]/g, ""))}
            keyboardType="decimal-pad"
            style={styles.input}
          />
          <Text style={styles.small}>Reason<RequiredStar /></Text>
          <TextInput
            testID="subpay-refund-reason"
            value={refundReason}
            onChangeText={setRefundReason}
            placeholder="Reason"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <Pressable
            testID="subpay-refund-save"
            disabled={busy}
            onPress={submitRefund}
            style={({ pressed }) => [styles.actBtn, styles.actDangerSolid, (pressed || busy) && { opacity: 0.85 }]}
          >
            <Text style={styles.actPrimaryText}>Record Refund</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellLabel}>{label}</Text>
      <Text style={styles.cellValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xl * 2 },
  empty: { textAlign: "center", color: colors.muted, marginTop: spacing.xl },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  chip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.onBrandPrimary },
  card: {
    ...listCard,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 11, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: spacing.sm },
  cell: { width: "50%", paddingVertical: 4 },
  cellLabel: { fontSize: 10, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  cellValue: { fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  txn: { fontSize: 11.5, color: colors.onSurfaceSecondary, marginTop: spacing.sm },
  note: { fontSize: 12, color: colors.warningStrong, marginTop: 4 },
  actBtn: {
    marginTop: spacing.sm,
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  actPrimary: { backgroundColor: colors.brandPrimary },
  actPrimaryText: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
  actDanger: { backgroundColor: colors.errorBg, borderWidth: 1, borderColor: colors.error },
  actDangerText: { color: colors.error, fontWeight: "800", fontSize: 14 },
  actDangerSolid: { backgroundColor: colors.error },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
  },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  small: { fontSize: 11.5, fontWeight: "700", color: colors.muted, marginTop: spacing.sm },
  input: {
    minHeight: input.height,
    paddingHorizontal: spacing.md,
    borderRadius: input.radius,
    borderWidth: 1,
    borderColor: input.borderColor,
    backgroundColor: colors.surface,
    fontSize: 15,
    color: colors.onSurface,
    marginTop: 4,
  },
});
