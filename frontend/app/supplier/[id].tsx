import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../../src/AppText";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useSafeAreaInsets } from "../../src/safeArea";
import { addSupplierPayment, deleteCustomer, getCustomer, getSupplierLedger } from "../../src/store";
import { ActionSheet } from "../../src/ActionSheet";
import type { SupplierLedgerRow } from "../../src/store";
import type { Customer } from "../../src/types";
import { PAYMENT_METHODS } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { Button, Field } from "../../src/ui";
import { Modal } from "../../src/AppModal";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";
import { EmptyScene } from "../../src/HomeToday";

const rs = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

/** Khata Book → Supplier ledger: Purchases − Payments = You'll Pay. */
export default function SupplierDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [sup, setSup] = useState<Customer | undefined>();
  const [led, setLed] = useState<Awaited<ReturnType<typeof getSupplierLedger>> | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("Cash");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [delOpen, setDelOpen] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setSup(await getCustomer(id));
    setLed(await getSupplierLedger(id));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  const onPay = async () => {
    const amt = parseFloat(amount);
    if (!(amt > 0)) {
      setErr("Enter an amount");
      return;
    }
    setSaving(true);
    try {
      await addSupplierPayment({ supplierId: id!, amount: amt, date: new Date().toISOString(), method, note: note.trim() });
      toast.success("Payment recorded");
      setPayOpen(false);
      setAmount("");
      setNote("");
      load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save payment");
    } finally {
      setSaving(false);
    }
  };

  const toPay = led?.toPay ?? 0;
  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={sup?.name || "Supplier"}
        subtitle={sup?.phone || "Supplier ledger"}
        fallbackHref="/customers"
        right={
          <View style={{ flexDirection: "row" }}>
            <Pressable
              testID="supplier-edit"
              onPress={() => router.push(`/add-customer?editId=${id}&party=supplier`)}
              hitSlop={8}
              style={styles.editBtn}
              accessibilityLabel="Edit supplier"
            >
              <Ionicons name="create-outline" size={20} color={colors.onBrand} />
            </Pressable>
            <Pressable
              testID="supplier-delete"
              onPress={() => setDelOpen(true)}
              hitSlop={8}
              style={styles.editBtn}
              accessibilityLabel="Delete supplier"
            >
              <Ionicons name="trash-outline" size={20} color={colors.onBrand} />
            </Pressable>
          </View>
        }
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120 }}>
        <View style={styles.summary} testID="supplier-summary">
          <Text style={styles.sumLbl}>{toPay >= 0 ? "You'll Pay" : "Advance with supplier"}</Text>
          <Text testID="supplier-to-pay" style={[styles.sumAmt, toPay < 0 && { color: colors.success }]}>{rs(toPay)}</Text>
          <View style={styles.sumRow}>
            {(
              [
                ["Opening", led?.opening ?? 0],
                ["Purchases", led?.purchases ?? 0],
                ["Paid", led?.paid ?? 0],
              ] as const
            ).map(([l, v]) => (
              <View key={l} style={styles.sumCell}>
                <Text style={styles.cellLbl}>{l}</Text>
                <Text style={styles.cellVal}>{rs(v)}</Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={styles.section}>Transactions</Text>
        {led && led.rows.length === 0 ? (
          <EmptyScene title="No transactions yet" hint="Link this supplier to a Loading Point or record a payment" />
        ) : (
          <View style={styles.list}>
            {(led?.rows || []).map((r: SupplierLedgerRow, i) => (
              <View key={r.id} style={[styles.row, i > 0 && styles.rowDivider]} testID={`supplier-txn-${r.kind}`}>
                <View style={[styles.dot, { backgroundColor: r.amount < 0 ? colors.successBg : colors.warningBg }]}>
                  <Ionicons
                    name={r.amount < 0 ? "arrow-up" : r.kind === "purchase_bill" ? "document-text-outline" : "cube-outline"}
                    size={16}
                    color={r.amount < 0 ? colors.success : colors.warningStrong}
                  />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {fmtDate(r.date)}{r.sub ? ` · ${r.sub}` : ""}
                  </Text>
                </View>
                <Text style={[styles.rowAmt, { color: r.amount < 0 ? colors.success : colors.onSurface }]}>
                  {r.amount < 0 ? "− " : ""}{rs(r.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <Button testID="supplier-pay-btn" label="Pay Supplier" onPress={() => { setErr(undefined); setPayOpen(true); }} fullWidth />
      </View>

      <ActionSheet
        testID="supplier-delete-sheet"
        visible={delOpen}
        onClose={() => setDelOpen(false)}
        title={`Delete ${sup?.name || "supplier"}?`}
        subtitle="Its payments and purchase bills are removed too. Loading points are only unlinked."
        actions={[
          {
            key: "del",
            label: "Delete Supplier",
            ionicon: "trash-outline",
            tone: "danger",
            testID: "supplier-delete-confirm",
            onPress: async () => {
              setDelOpen(false);
              try {
                await deleteCustomer(id!);
                toast.success("Supplier deleted");
                if (router.canGoBack()) router.back();
                else router.replace("/customers");
              } catch (e: any) {
                toast.error(e?.message || "Could not delete supplier");
              }
            },
          },
        ]}
      />

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)} avoidKeyboard>
        <Pressable style={styles.backdrop} onPress={() => setPayOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="supplier-pay-sheet">
          <Text style={styles.sheetTitle}>Pay {sup?.name || "Supplier"}</Text>
          <Field
            testID="supplier-pay-amount"
            label="Amount *"
            icon="cash-outline"
            prefix="₹"
            value={amount}
            onChangeText={(t) => { setAmount(t.replace(/[^\d.]/g, "")); setErr(undefined); }}
            keyboardType="decimal-pad"
            placeholder="0"
            error={err}
          />
          <Text style={styles.methodLbl}>Payment Method</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {PAYMENT_METHODS.map((m) => (
              <Pressable
                key={m}
                testID={`supplier-pay-method-${m}`}
                onPress={() => setMethod(m)}
                style={[styles.chip, method === m && styles.chipOn]}
              >
                <Text style={[styles.chipText, method === m && styles.chipTextOn]}>{m}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ height: spacing.md }} />
          <Field testID="supplier-pay-note" label="Note" icon="create-outline" value={note} onChangeText={setNote} placeholder="Reference / remarks" />
          <Button testID="supplier-pay-save" label={saving ? "Saving…" : "Save Payment"} onPress={onPay} disabled={saving} fullWidth />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  editBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  summary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    borderLeftColor: colors.warningStrong,
    borderRadius: 16,
    padding: spacing.lg,
  },
  sumLbl: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  sumAmt: { fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.error, marginTop: 4 },
  sumRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  sumCell: { flex: 1, padding: 10, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  cellLbl: { fontSize: 12, color: colors.muted },
  cellVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  section: { fontSize: 15, fontWeight: "800", color: colors.onSurface, marginTop: spacing.lg, marginBottom: spacing.sm },
  list: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  dot: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  rowAmt: { fontFamily: monoFont, fontSize: 14, fontWeight: "800" },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: spacing.lg,
  },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.md },
  methodLbl: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary, marginBottom: spacing.sm },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center", backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.brand, fontWeight: "700" },
});
