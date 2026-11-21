import Ionicons from "@react-native-vector-icons/ionicons";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

/** One payment-method list for every advance / settlement popup
 *  (Give Advance, Add Advance, Edit Transaction, Settle). */
export const ADVANCE_METHODS = [
  "Cash",
  "PhonePe",
  "Google Pay",
  "Paytm",
  "UPI Scan",
  "Bank Transfer",
  "Cheque",
  "Other",
] as const;
export type AdvanceMethod = (typeof ADVANCE_METHODS)[number];

const ICONS: Record<AdvanceMethod, string> = {
  Cash: "cash-outline",
  PhonePe: "phone-portrait-outline",
  "Google Pay": "logo-google",
  Paytm: "wallet-outline",
  "UPI Scan": "qr-code-outline",
  "Bank Transfer": "business-outline",
  Cheque: "document-text-outline",
  Other: "ellipsis-horizontal-circle-outline",
};

/** Maps old saved values ("UPI", "Bank", "gpay"…) onto the list above so
 *  an edit popup always opens with the saved method selected. */
export function normalizeAdvanceMethod(m?: string | null): AdvanceMethod | "" {
  const v = (m || "").trim().toLowerCase();
  if (!v) return "";
  const exact = ADVANCE_METHODS.find((x) => x.toLowerCase() === v);
  if (exact) return exact;
  if (v.includes("phonepe")) return "PhonePe";
  if (v.includes("google") || v.includes("gpay")) return "Google Pay";
  if (v.includes("paytm")) return "Paytm";
  if (v.includes("upi")) return "UPI Scan";
  if (v.includes("bank") || v.includes("transfer") || v.includes("neft") || v.includes("imps")) return "Bank Transfer";
  if (v.includes("cheque") || v.includes("check")) return "Cheque";
  if (v.includes("cash")) return "Cash";
  return "Other";
}

export function advanceMethodIcon(m?: string | null): string {
  const n = normalizeAdvanceMethod(m);
  return n ? ICONS[n] : "wallet-outline";
}

export function AdvanceMethodChips({
  value,
  onChange,
  testIDFor,
}: {
  value: string;
  onChange: (m: AdvanceMethod) => void;
  testIDFor: (m: AdvanceMethod) => string;
}) {
  const selected = normalizeAdvanceMethod(value);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {ADVANCE_METHODS.map((m) => {
        const on = selected === m;
        return (
          <Pressable
            key={m}
            testID={testIDFor(m)}
            onPress={() => onChange(m)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons
              name={(on ? "checkmark-circle" : ICONS[m]) as any}
              size={16}
              color={on ? colors.brandPrimary : colors.onSurfaceSecondary}
            />
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
              {m}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginBottom: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm, paddingRight: spacing.sm },
  chip: {
    width: 132,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  label: { fontSize: 13, fontWeight: "500", color: colors.onSurface },
  labelOn: { color: colors.brandPrimary, fontWeight: "600" },
});
