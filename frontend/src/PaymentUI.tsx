// One Payment UI standard (Nov 2026) — Receive Payment is the base.
// Every payment-type form (Receive, Pay Supplier, Salary Advance, Trip
// Advance) uses these so amount + method look identical everywhere.
import Ionicons from "@react-native-vector-icons/ionicons";
import React from "react";
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, fieldLabelStyle, radius, spacing } from "./theme";

export type PayMethodOption = { value: string; label: string; icon: string };

/** FINAL standard (Nov 2026): same 6 methods, same order, on every payment
 *  page. `bankValue` = the value this screen saves for Bank Transfer
 *  (customer / supplier payments store "Account Transfer"). */
export function standardPayOptions(bankValue = "Bank Transfer"): PayMethodOption[] {
  return [
    { value: "Cash", label: "Cash", icon: "cash-outline" },
    { value: "PhonePe", label: "PhonePe", icon: "phone-portrait-outline" },
    { value: "Google Pay", label: "Google Pay", icon: "logo-google" },
    { value: "Cheque", label: "Cheque", icon: "document-text-outline" },
    { value: bankValue, label: "Bank Transfer", icon: "business-outline" },
    { value: "Other", label: "Other", icon: "ellipsis-horizontal-circle-outline" },
  ];
}

/** Big ₹ amount card. */
export function PayAmountCard({
  label,
  value,
  onChangeText,
  error,
  testID,
  autoFocus,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  error?: string;
  testID?: string;
  autoFocus?: boolean;
}) {
  return (
    <View style={[s.card, !!error && { borderColor: colors.error }]}>
      <Text style={s.label}>{label}</Text>
      <View style={s.row}>
        <Text style={s.rs}>₹</Text>
        <TextInput
          testID={testID}
          value={value}
          onChangeText={(t) => onChangeText(t.replace(/[^\d.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={colors.muted}
          autoFocus={autoFocus}
          style={[s.input, Platform.OS === "web" ? ({ outlineWidth: 0, outlineStyle: "none" } as any) : null]}
        />
      </View>
      {error ? <Text style={s.err}>{error}</Text> : null}
    </View>
  );
}

/** Payment method chips — one horizontal scroll row; chips size to their
 *  label so nothing is ever cut. */
export function PayMethodChips({
  label = "Payment method",
  options,
  value,
  onChange,
  testIDFor,
}: {
  label?: string | null;
  options: PayMethodOption[];
  value: string;
  onChange: (v: string) => void;
  testIDFor: (v: string) => string;
}) {
  return (
    <View style={{ marginBottom: spacing.lg }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.grid}
        keyboardShouldPersistTaps="handled"
      >
        {options.map((o) => {
          const on = value === o.value;
          return (
            <Pressable
              key={o.value}
              testID={testIDFor(o.value)}
              onPress={() => onChange(o.value)}
              accessibilityRole="button"
              accessibilityLabel={o.value}
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [s.chip, on && s.chipOn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons
                name={(on ? "checkmark-circle" : o.icon) as any}
                size={16}
                color={on ? colors.brand : colors.onSurfaceSecondary}
              />
              <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  label: { ...fieldLabelStyle },
  row: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  rs: { fontSize: 28, fontWeight: "700", color: colors.onSurface, marginRight: 6 },
  input: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: "700", color: colors.onSurface, paddingVertical: 4 },
  err: { color: colors.error, fontSize: 12, fontWeight: "600", marginTop: 4 },
  grid: { flexDirection: "row", gap: spacing.sm, paddingRight: spacing.xl },
  chip: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { borderColor: colors.brand, backgroundColor: colors.brandNavyTint },
  chipText: { fontSize: 14, fontWeight: "500", color: colors.onSurface },
  chipTextOn: { color: colors.brand, fontWeight: "700" },
});
