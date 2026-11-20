// Received Payments — every payment customers have paid to the business.
// Opened from Home → "Received". (The /payments page is the Super Admin
// subscription list and is unrelated to this.)
import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { ListSkeleton } from "../src/ListSkeleton";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { formatCurrency, formatDate, formatInvNo, listCustomers, listPayments, listQuotes } from "../src/store";
import { colors, monoFont, radius, spacing } from "../src/theme";
import type { Payment } from "../src/types";
import { paymentMethodNote, shortInvoiceRef } from "../src/paymentMeta";

type Row = Payment & { customerName: string; invoiceLabel: string | null };

const METHOD_ICON: Record<string, string> = {
  Cash: "cash-outline",
  PhonePe: "phone-portrait-outline",
  "Google Pay": "logo-google",
  Cheque: "document-text-outline",
  "Account Transfer": "business-outline",
};

export default function ReceivedPaymentsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [pays, custs, quotes] = await Promise.all([listPayments(), listCustomers(), listQuotes({ includeVoid: true })]);
    const names = new Map(custs.map((c) => [c.id, c.name]));
    const invNo = new Map(quotes.map((x) => [x.id, x.number]));
    setRows(
      pays
        .filter((p) => names.has(p.customerId))
        .map((p) => ({
          ...p,
          customerName: names.get(p.customerId) || "Customer",
          invoiceLabel: p.invoiceId && invNo.get(p.invoiceId) ? formatInvNo(invNo.get(p.invoiceId) as string) : null,
        }))
        .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || "")),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!rows || !s) return rows || [];
    return rows.filter(
      (r) =>
        r.customerName.toLowerCase().includes(s) ||
        (r.method || "").toLowerCase().includes(s) ||
        (r.invoiceLabel || "").toLowerCase().includes(s) ||
        (r.note || "").toLowerCase().includes(s) ||
        String(r.amount).includes(s),
    );
  }, [rows, q]);
  const total = shown.reduce((a, r) => a + (Number(r.amount) || 0), 0);

  return (
    <View style={styles.root}>
      <ScreenHeader title="Received Payments" subtitle="Payments from customers" testID="received-payments-header" />
      {rows === null ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                setRefreshing(false);
              }}
              tintColor={colors.brand}
            />
          }
          ListHeaderComponent={
            <View>
              <View style={styles.summary} testID="received-payments-total">
                <Text style={styles.summaryLbl}>Total Received</Text>
                <Text style={styles.summaryAmt}>{formatCurrency(total)}</Text>
                <Text style={styles.summaryHint}>
                  {shown.length} payment{shown.length === 1 ? "" : "s"}
                </Text>
              </View>
              <View style={styles.search}>
                <Ionicons name="search" size={18} color={colors.muted} />
                <TextInput
                  testID="received-payments-search"
                  value={q}
                  onChangeText={setQ}
                  placeholder="Search customer, method, invoice"
                  placeholderTextColor={colors.muted}
                  style={styles.searchInput}
                />
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty} testID="received-payments-empty">
              <Ionicons name="wallet-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>{q ? "No matching payments" : "No payments yet"}</Text>
              {!q ? (
                <Pressable testID="received-payments-add" onPress={() => router.push("/add-payment")} style={styles.emptyCta}>
                  <Ionicons name="add" size={18} color={colors.onBrand} />
                  <Text style={styles.emptyCtaText}>Record Payment</Text>
                </Pressable>
              ) : null}
            </View>
          }
          renderItem={({ item: r }) => (
            <Pressable
              testID={`received-payment-${r.id}`}
              onPress={() => router.push(`/customer/${r.customerId}`)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.icon}>
                <Ionicons name={(METHOD_ICON[r.method || ""] || "wallet-outline") as any} size={18} color={colors.success} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name} numberOfLines={1}>{r.customerName}</Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {formatDate((r.date || "").length <= 10 ? r.date + "T00:00:00" : r.date)} • {r.method || "Payment"}
                  {r.receiptNo ? ` • ${String(r.receiptNo).startsWith("#") ? r.receiptNo : `#${r.receiptNo}`}` : ""}
                </Text>
                {(() => {
                  // Note without the method echo / duplicate invoice ref.
                  const inv = r.invoiceLabel ? shortInvoiceRef(String(r.invoiceLabel)) : "";
                  const rest = paymentMethodNote(r.method, r.note);
                  let note = r.method && rest.startsWith(r.method) ? rest.slice(r.method.length).replace(/^\s*•\s*/, "") : rest;
                  if (inv && note.toLowerCase() === inv.toLowerCase()) note = "";
                  return inv || note ? (
                    <Text style={styles.ref} numberOfLines={1}>
                      {[inv, note].filter(Boolean).join(" • ")}
                    </Text>
                  ) : null;
                })()}
              </View>
              <Text style={styles.amt}>{formatCurrency(Number(r.amount) || 0)}</Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  summary: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  summaryLbl: { fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "500" },
  summaryAmt: { fontSize: 24, fontWeight: "700", color: colors.success, fontFamily: monoFont, marginTop: 4 },
  summaryHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.onSurface, paddingVertical: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.successBg,
  },
  name: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  ref: { fontSize: 12, color: colors.onSurfaceSecondary, marginTop: 2 },
  amt: { fontSize: 14, fontWeight: "700", color: colors.success, fontFamily: monoFont },
  empty: { alignItems: "center", padding: spacing.xl, gap: spacing.sm },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  emptyCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: 10,
    backgroundColor: colors.brand,
    marginTop: spacing.sm,
  },
  emptyCtaText: { color: colors.onBrand, fontSize: 14, fontWeight: "600" },
});
