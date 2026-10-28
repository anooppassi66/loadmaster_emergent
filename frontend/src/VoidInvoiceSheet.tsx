import { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { Field } from "./ui";
import { colors, radius, spacing } from "./theme";
import { formatCurrency, formatInvNo, linkedPaymentsTotal } from "./store";
import type { QuoteRecord } from "./types";

const REASONS = ["Wrong rate / amount", "Duplicate invoice", "Order cancelled", "Wrong customer"];

/** Confirm + reason popup for voiding a GST invoice (never deletes it). */
export function VoidInvoiceSheet({
  rec,
  onClose,
  onConfirm,
}: {
  rec: QuoteRecord | null;
  onClose: () => void;
  onConfirm: (rec: QuoteRecord, reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [paid, setPaid] = useState(0);
  useEffect(() => {
    setReason("");
    setPaid(0);
    if (rec) linkedPaymentsTotal(rec.id).then(setPaid).catch(() => {});
  }, [rec]);
  const ok = reason.trim().length >= 3;

  return (
    <Modal visible={!!rec} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.backdrop}>
        <View style={styles.card} testID="void-sheet">
          <View style={styles.iconWrap}>
            <Ionicons name="ban-outline" size={26} color={colors.error} />
          </View>
          <Text style={styles.title}>Void {rec ? formatInvNo(rec.number) : ""}?</Text>
          <Text style={styles.body}>
            The invoice stays on record (number, date, customer, GST) marked VOID and is removed from
            balances, totals and GST report amounts. It can&apos;t be edited after this.
          </Text>
          {paid > 0 ? (
            <Text style={styles.note} testID="void-paid-note">
              {formatCurrency(paid)} already received on this invoice stays in payment history as the
              customer&apos;s credit.
            </Text>
          ) : null}
          <Text style={styles.warn}>
            Already filed in GSTR-1? Issue a Credit Note instead of voiding.
          </Text>
          <View style={styles.chips}>
            {REASONS.map((r) => (
              <Pressable
                key={r}
                testID={`void-chip-${REASONS.indexOf(r)}`}
                onPress={() => setReason(r)}
                style={[styles.chip, reason === r && styles.chipOn]}
              >
                <Text style={[styles.chipText, reason === r && { color: colors.onBrand }]}>{r}</Text>
              </Pressable>
            ))}
          </View>
          <Field
            testID="void-reason"
            label="Void Reason *"
            placeholder="Why is this invoice being voided?"
            value={reason}
            onChangeText={setReason}
          />
          <View style={styles.row}>
            <Pressable testID="void-cancel" onPress={onClose} style={[styles.btn, styles.btnGhost]}>
              <Text style={styles.btnGhostText}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="void-confirm"
              disabled={!ok}
              onPress={() => rec && onConfirm(rec, reason.trim())}
              style={[styles.btn, styles.btnDanger, !ok && { opacity: 0.45 }]}
            >
              <Text style={styles.btnDangerText}>Void Invoice</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", padding: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg },
  iconWrap: {
    alignSelf: "center",
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  title: { fontSize: 17, fontWeight: "900", color: colors.onSurface, textAlign: "center" },
  body: { fontSize: 12.5, color: colors.onSurfaceSecondary, textAlign: "center", marginTop: 6, lineHeight: 18 },
  note: { fontSize: 12, color: colors.brandPrimary, fontWeight: "700", textAlign: "center", marginTop: 8 },
  warn: { fontSize: 11.5, color: colors.error, fontWeight: "700", textAlign: "center", marginTop: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: spacing.md },
  chip: {
    paddingHorizontal: 10,
    minHeight: 34,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.error, borderColor: colors.error },
  chipText: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  row: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  btnGhost: { borderWidth: 1, borderColor: colors.border },
  btnGhostText: { fontWeight: "800", color: colors.onSurface },
  btnDanger: { backgroundColor: colors.error },
  btnDangerText: { fontWeight: "900", color: "#FFFFFF" },
});
