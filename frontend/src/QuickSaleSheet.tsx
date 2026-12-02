import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ActionSheet } from "./ActionSheet";
import { AppText as Text } from "./AppText";
import { Field } from "./ui";
import { formatCurrency, formatDate, formatDcNo } from "./store";
import { colors, monoFont, radius, spacing } from "./theme";
import type { Trip } from "./types";

/**
 * Draft trip → "Add Sale" quick sheet: read-only trip summary, Sale
 * Qty (prefilled from purchase qty) + Sale Rate, live amount/margin,
 * Save Sale (stays draft) / Save & Approve, and a link to the full form.
 */
export function QuickSaleSheet({
  trip,
  customerName,
  materialName,
  onClose,
  onSave,
  onEditFull,
}: {
  trip: Trip | null;
  customerName?: string;
  materialName?: string;
  onClose: () => void;
  onSave: (qty: number, rate: number, approve: boolean) => Promise<void>;
  onEditFull: () => void;
}) {
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [err, setErr] = useState<{ qty?: string; rate?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!trip) return;
    const q = Number(trip.quantity) || Number(trip.purchaseQuantity) || 0;
    setQty(q ? String(q) : "");
    setRate(Number(trip.rate) ? String(trip.rate) : "");
    setErr({});
  }, [trip]);

  const q = parseFloat(qty) || 0;
  const r = parseFloat(rate) || 0;
  const amount = +(q * r).toFixed(2);
  const pq = Number(trip?.purchaseQuantity) || 0;
  const pr = Number(trip?.purchaseRate) || 0;
  const purchase = +(pq * pr).toFixed(2);
  const margin = purchase > 0 && amount > 0 ? +(amount - purchase).toFixed(2) : null;

  const submit = async (approve: boolean) => {
    const e: typeof err = {};
    if (!(q > 0)) e.qty = "Enter sale quantity";
    if (!(r > 0)) e.rate = "Enter sale rate";
    setErr(e);
    if (e.qty || e.rate || busy) return;
    setBusy(true);
    try {
      await onSave(q, r, approve);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ActionSheet
      testID="quick-sale-sheet"
      visible={!!trip}
      onClose={onClose}
      title={trip?.dcNo ? `Add Sale · DC ${formatDcNo(trip.dcNo)}` : "Add Sale"}
      actions={[]}
      closeIcon
      avoidKeyboard
    >
      {trip ? (
        <View>
          <View style={styles.summary}>
            <Text style={styles.sumMain} numberOfLines={1}>
              {[customerName || (trip as any).customerName || "Customer", materialName, formatDate(trip.date)].filter(Boolean).join(" · ")}
            </Text>
            {pq > 0 ? (
              <Text style={styles.sumSub} numberOfLines={1}>
                {`Purchase  ${pq} × ₹${pr} = ${formatCurrency(purchase)}`}
              </Text>
            ) : null}
          </View>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Field
                testID="quick-sale-qty"
                label="Sale Qty *"
                value={qty}
                onChangeText={(t) => {
                  setQty(t.replace(/[^\d.]/g, ""));
                  if (err.qty) setErr((p) => ({ ...p, qty: undefined }));
                }}
                keyboardType="decimal-pad"
                mono
                error={err.qty}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                testID="quick-sale-rate"
                label="Sale Rate (₹) *"
                value={rate}
                onChangeText={(t) => {
                  setRate(t.replace(/[^\d.]/g, ""));
                  if (err.rate) setErr((p) => ({ ...p, rate: undefined }));
                }}
                keyboardType="decimal-pad"
                autoFocus
                mono
                error={err.rate}
              />
            </View>
          </View>
          <View style={styles.totals}>
            <Text style={styles.totLbl}>Amount</Text>
            <Text style={styles.totAmt} testID="quick-sale-amount">{formatCurrency(amount)}</Text>
            <View style={{ flex: 1 }} />
            {margin !== null ? (
              <Text
                style={[styles.margin, { color: margin < 0 ? colors.error : colors.success }]}
                testID="quick-sale-margin"
              >
                {`${margin < 0 ? "Loss" : "Margin"} ${margin < 0 ? "−" : "+"}${formatCurrency(Math.abs(margin))}`}
              </Text>
            ) : null}
          </View>
          <View style={styles.btnRow}>
            <Pressable
              testID="quick-sale-save"
              disabled={busy}
              onPress={() => submit(false)}
              style={({ pressed }) => [styles.btn, styles.btnGhost, (pressed || busy) && { opacity: 0.8 }]}
            >
              <Text style={styles.btnGhostText}>Save Sale</Text>
            </Pressable>
            <Pressable
              testID="quick-sale-approve"
              disabled={busy}
              onPress={() => submit(true)}
              style={({ pressed }) => [styles.btn, styles.btnPrimary, (pressed || busy) && { opacity: 0.85 }]}
            >
              <Text style={styles.btnPrimaryText}>Save & Approve</Text>
            </Pressable>
          </View>
          <Pressable testID="quick-sale-full" onPress={onEditFull} style={styles.fullLink} hitSlop={6}>
            <Text style={styles.fullLinkText}>Edit full trip details ›</Text>
          </Pressable>
        </View>
      ) : null}
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  summary: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    gap: 4,
  },
  sumMain: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  sumSub: { fontSize: 13, color: colors.onSurfaceSecondary, fontFamily: monoFont },
  row: { flexDirection: "row", gap: spacing.md, marginTop: spacing.md },
  totals: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: spacing.md },
  totLbl: { fontSize: 13, color: colors.muted, fontWeight: "500" },
  totAmt: { fontSize: 18, fontWeight: "800", color: colors.onSurface, fontFamily: monoFont },
  margin: { fontSize: 13, fontWeight: "700", fontFamily: monoFont },
  btnRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.lg },
  btn: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  btnGhost: { borderWidth: 1.5, borderColor: colors.brand, backgroundColor: colors.surface },
  btnGhostText: { color: colors.brand, fontWeight: "700", fontSize: 15 },
  btnPrimary: { backgroundColor: colors.brand },
  btnPrimaryText: { color: colors.onBrand, fontWeight: "700", fontSize: 15 },
  fullLink: { alignSelf: "center", minHeight: 44, justifyContent: "center", marginTop: spacing.xs },
  fullLinkText: { color: colors.brandPrimary, fontWeight: "600", fontSize: 14 },
});
