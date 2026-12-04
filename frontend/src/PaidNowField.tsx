// "Paid to supplier" control shared by Add Trip (purchase) and the
// Supplier ledger's Add Purchase sheet: Not Paid / Full / Partial +
// method, so the purchase and its payment are saved in ONE entry.
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { PayMethodChips, standardPayOptions } from "./PaymentUI";
import { colors, fieldLabelStyle, radius, spacing } from "./theme";
import { Field } from "./ui";
import { formatCurrency } from "./store";

export type PaidMode = "none" | "full" | "partial";

/** Amount actually paid now for `total` (0 when nothing valid). */
export function paidNowAmount(mode: PaidMode, partial: string, total: number): number {
  if (mode === "full") return total;
  if (mode === "partial") return Math.max(0, parseFloat(partial) || 0);
  return 0;
}

/** Validation message for a paid-now choice, or undefined when fine. */
export function paidNowError(mode: PaidMode, partial: string, total: number): string | undefined {
  if (mode !== "partial") return undefined;
  const v = parseFloat(partial) || 0;
  if (!(v > 0)) return "Enter the amount paid";
  if (v >= total) return "Partial must be less than the purchase — choose Full Paid";
  return undefined;
}

const MODES: { key: PaidMode; label: string }[] = [
  { key: "none", label: "Not Paid" },
  { key: "full", label: "Full Paid" },
  { key: "partial", label: "Partial" },
];

export function PaidNowField({
  total,
  mode,
  onMode,
  partial,
  onPartial,
  method,
  onMethod,
  error,
  testID = "paid-now",
}: {
  total: number;
  mode: PaidMode;
  onMode: (m: PaidMode) => void;
  partial: string;
  onPartial: (v: string) => void;
  method: string;
  onMethod: (m: string) => void;
  error?: string;
  testID?: string;
}) {
  const paid = paidNowAmount(mode, partial, total);
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);
  return (
    <View style={s.wrap} testID={testID}>
      <Text style={s.label}>Paid to supplier</Text>
      <View style={s.seg}>
        {MODES.map((m) => {
          const on = mode === m.key;
          return (
            <Pressable
              key={m.key}
              testID={`${testID}-${m.key}`}
              onPress={() => onMode(m.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.segBtn, on && s.segBtnOn]}
            >
              <Text style={[s.segText, on && s.segTextOn]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {mode === "partial" ? (
        <Field
          testID={`${testID}-amount`}
          label="Amount paid"
          prefix="₹"
          value={partial}
          onChangeText={(t) => onPartial(t.replace(/[^\d.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="0"
          error={error}
        />
      ) : null}
      {mode !== "none" ? (
        <PayMethodChips
          label={null}
          options={standardPayOptions("Account Transfer")}
          value={method}
          onChange={onMethod}
          testIDFor={(m) => `${testID}-method-${m.replace(/\s+/g, "-").toLowerCase()}`}
        />
      ) : null}
      {total > 0 && !(error ?? paidNowError(mode, partial, total)) ? (
        <Text style={[s.due, due === 0 && { color: colors.success }]} testID={`${testID}-due`}>
          {due === 0 ? "Fully paid · no balance due" : `Due to supplier: ${formatCurrency(due)}`}
        </Text>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { ...fieldLabelStyle },
  seg: {
    flexDirection: "row",
    gap: 6,
    padding: 4,
    marginTop: 4,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  segBtn: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  segBtnOn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.brand },
  segText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  segTextOn: { color: colors.brand, fontWeight: "800" },
  due: { fontSize: 12.5, fontWeight: "700", color: colors.warningStrong, marginTop: -4 },
});
