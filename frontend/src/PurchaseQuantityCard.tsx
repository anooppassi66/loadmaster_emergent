/**
 * PurchaseQuantityCard — the PURCHASE QUANTITY card from the Add Trip
 * page, extracted verbatim so other surfaces (the Loading / Start Trip
 * bottom sheet) render the exact same inputs instead of re-created
 * copies: the amber badge with the ⓘ info-icon toggle, the M.Ton/KG
 * unit switch, the Weigh Slip + Royalty / E-Way Bill photo fields, the
 * quantity & rate inputs and the Total Cost pill.
 *
 * Controlled component — every value lives in the parent so the Add
 * Trip page keeps its sale-qty auto-mirror and kg→ton conversion while
 * the bottom sheet manages its own draft state. testIDs match the Add
 * Trip page's original ones exactly (only one host is mounted at a
 * time, so there is no collision).
 */

import { useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";
import { Field } from "./ui";
import { BillPhotoField } from "./BillPhotoField";
import { formatCurrency } from "./store";

export function PurchaseQuantityCard({
  purchaseQty,
  purchaseRate,
  onChangePurchaseQty,
  onChangePurchaseRate,
  weightUnit,
  onSwitchUnit,
  billPhoto,
  royaltyPhoto,
  onChangeBillPhoto,
  onChangeRoyaltyPhoto,
  qtyError,
  rateError,
  children,
}: {
  purchaseQty: string;
  purchaseRate: string;
  onChangePurchaseQty: (v: string) => void;
  onChangePurchaseRate: (v: string) => void;
  weightUnit: "ton" | "kg";
  onSwitchUnit: (next: "ton" | "kg") => void;
  billPhoto?: string;
  royaltyPhoto?: string;
  onChangeBillPhoto: (uri?: string) => void;
  onChangeRoyaltyPhoto: (uri?: string) => void;
  qtyError?: string;
  rateError?: string;
  /** Extra content rendered inside the card under the Total Cost pill
   *  (the Add Trip page passes its Payment Type section here). */
  children?: ReactNode;
}) {
  // PURCHASE QUANTITY info tooltip — the helper copy lives behind the
  // ⓘ icon; tapping the icon toggles this bubble.
  const [showPurchaseInfo, setShowPurchaseInfo] = useState(false);
  const purchaseAmount = useMemo(() => {
    const q = parseFloat(purchaseQty);
    const r = parseFloat(purchaseRate);
    if (isNaN(q) || isNaN(r)) return 0;
    return +(q * r).toFixed(2);
  }, [purchaseQty, purchaseRate]);

  return (
    <View style={styles.groupCard}>
      <View style={styles.unitRow}>
        <View
          style={[
            styles.groupBadge,
            {
              backgroundColor: colors.warning,
              marginBottom: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
            },
          ]}
        >
          <Text style={styles.groupBadgeText}>PURCHASE QUANTITY</Text>
          {/* ⓘ — helper copy lives behind this icon; tap to show
              the explanation, tap again to hide it. */}
          <Pressable
            testID="purchase-info-icon"
            onPress={() => setShowPurchaseInfo((v) => !v)}
            hitSlop={8}
          >
            <Ionicons
              name="information-circle"
              size={16}
              color="#FFFFFF"
            />
          </Pressable>
        </View>
        {/* Weight unit toggle — applied to BOTH purchase & sale so
            a supervisor thinking in KG doesn't have to switch twice. */}
        <View style={styles.unitToggle} testID="weight-unit-toggle">
          <Pressable
            testID="unit-ton"
            onPress={() => onSwitchUnit("ton")}
            style={[
              styles.unitToggleBtn,
              weightUnit === "ton" && styles.unitToggleBtnActive,
            ]}
          >
            <Text
              style={[
                styles.unitToggleText,
                weightUnit === "ton" && styles.unitToggleTextActive,
              ]}
            >
              M.Ton
            </Text>
          </Pressable>
          <Pressable
            testID="unit-kg"
            onPress={() => onSwitchUnit("kg")}
            style={[
              styles.unitToggleBtn,
              weightUnit === "kg" && styles.unitToggleBtnActive,
            ]}
          >
            <Text
              style={[
                styles.unitToggleText,
                weightUnit === "kg" && styles.unitToggleTextActive,
              ]}
            >
              KG
            </Text>
          </Pressable>
        </View>
      </View>
      {/* Helper copy — hidden by default, shown only while the
          ⓘ icon on the PURCHASE QUANTITY badge is toggled on. */}
      {showPurchaseInfo ? (
        <Text style={styles.groupHint} testID="purchase-info-text">
          Required — what you paid the seller. Used to track profit per trip.
        </Text>
      ) : null}
      {/* Two OPTIONAL photos, side by side: the weigh slip and the
          royalty / e-way bill. A missing weigh slip is flagged on the
          Trip Card instead of blocking the save. */}
      <View style={styles.photoRow}>
        <View style={{ flex: 1 }}>
          <BillPhotoField
            testID="add-trip-bill-photo"
            label="Weigh Slip"
            value={billPhoto}
            compact
            onChange={onChangeBillPhoto}
          />
        </View>
        <View style={{ width: spacing.md }} />
        <View style={{ flex: 1 }}>
          <BillPhotoField
            testID="add-trip-royalty-photo"
            label="Royalty / E-Way Bill"
            value={royaltyPhoto}
            compact
            onChange={onChangeRoyaltyPhoto}
          />
        </View>
      </View>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Field
            testID="add-trip-purchase-qty"
            label={weightUnit === "kg" ? "Quantity (KG) *" : "Quantity (Ton) *"}
            placeholder="0.00"
            value={purchaseQty}
            onChangeText={onChangePurchaseQty}
            keyboardType="decimal-pad"
            mono
            error={qtyError}
          />
        </View>
        <View style={{ width: spacing.md }} />
        <View style={{ flex: 1 }}>
          <Field
            testID="add-trip-purchase-rate"
            label={weightUnit === "kg" ? "Rate (₹/KG) *" : "Rate (₹/Ton) *"}
            placeholder="0.00"
            value={purchaseRate}
            onChangeText={onChangePurchaseRate}
            keyboardType="decimal-pad"
            mono
            error={rateError}
          />
        </View>
      </View>
      <View style={[styles.totalPill, { backgroundColor: "#FEF3C7", borderColor: "#FDE68A" }]}>
        <Text style={[styles.totalPillLabel, { color: "#92400E" }]}>
          Total Cost
        </Text>
        <Text testID="add-trip-purchase-amount" style={[styles.totalPillValue, { color: "#92400E" }]}>
          {formatCurrency(purchaseAmount)}
        </Text>
      </View>
      {children}
    </View>
  );
}

/* Styles copied 1:1 from the Add Trip page stylesheet so the card is
   pixel-identical in every host. */
const styles = StyleSheet.create({
  groupCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  unitRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  groupBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  groupBadgeText: {
    color: "#fff",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  unitToggle: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 999,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unitToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  unitToggleBtnActive: {
    backgroundColor: colors.brandPrimary,
  },
  unitToggleText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.3,
  },
  unitToggleTextActive: {
    color: "#FFFFFF",
  },
  groupHint: {
    color: colors.muted,
    fontSize: 12,
    marginBottom: spacing.md,
    marginTop: -spacing.sm,
  },
  photoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  row: { flexDirection: "row" },
  totalPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  totalPillLabel: { fontWeight: "800", fontSize: 13 },
  totalPillValue: {
    fontFamily: monoFont,
    fontWeight: "800",
    fontSize: 18,
  },
});
