import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { MultiPhotoField } from "./MultiPhotoField";
import { Field } from "./ui";
import { formatCurrency } from "./store";
import type { PodItem } from "./BillPhotoPreview";
import { colors, monoFont, radius, spacing } from "./theme";

/**
 * The trip SALE card — Quantity + Rate, Total Amount and POD Photos.
 * Shared by the full Add/Approve Trip form and the Draft "Add Sale"
 * sheet so both always look and behave the same. `children` renders
 * between Total Amount and POD (rate hints / profit on the full form).
 */
export function SaleSection({
  qty,
  rate,
  onChangeQty,
  onChangeRate,
  qtyError,
  rateError,
  amount,
  podItems,
  onChangePod,
  children,
  anchor,
  testIDPrefix = "add-trip",
}: {
  qty: string;
  rate: string;
  onChangeQty: (v: string) => void;
  onChangeRate: (v: string) => void;
  qtyError?: string;
  rateError?: string;
  amount: number;
  podItems: PodItem[];
  onChangePod: (items: PodItem[]) => void;
  children?: ReactNode;
  /** Scroll anchor rendered above the fields (full form). */
  anchor?: ReactNode;
  testIDPrefix?: string;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>SALE</Text>
      {anchor}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field
            testID={`${testIDPrefix}-qty`}
            icon="scale-outline"
            label="Quantity *"
            height={48}
            placeholder="0"
            value={qty}
            onChangeText={onChangeQty}
            keyboardType="decimal-pad"
            mono
            error={qtyError}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Field
            testID={`${testIDPrefix}-rate`}
            icon="pricetag-outline"
            label="Rate (₹) *"
            height={48}
            placeholder="0"
            value={rate}
            onChangeText={onChangeRate}
            keyboardType="decimal-pad"
            mono
            error={rateError}
          />
        </View>
      </View>
      <View style={styles.totalPill}>
        <Text style={styles.totalLbl}>Total Amount</Text>
        <Text testID={`${testIDPrefix}-amount`} style={styles.totalVal}>
          {formatCurrency(amount).replace(/\.00$/, "")}
        </Text>
      </View>
      {children}
      {/* Optional POD (proof-of-delivery) photos. */}
      <View style={{ marginTop: spacing.md }}>
        <MultiPhotoField
          testID={`${testIDPrefix}-pod-photo`}
          label="POD Photos"
          titlePrefix="POD"
          items={podItems}
          onChange={onChangePod}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  title: { fontSize: 12, fontWeight: "700", letterSpacing: 0.8, color: colors.onSurfaceSecondary, marginBottom: spacing.md },
  row: { flexDirection: "row", gap: spacing.md },
  totalPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceTertiary,
    borderColor: colors.border,
  },
  totalLbl: { fontWeight: "800", fontSize: 13, color: colors.onSurfaceSecondary },
  totalVal: { fontFamily: monoFont, fontWeight: "800", fontSize: 18, color: colors.brand },
});
