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
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";
import { Field } from "./ui";
import { BillPhotoField } from "./BillPhotoField";
import { formatCurrency } from "./store";
import { useToast } from "./Toast";
import { useIsSupplier } from "./useIsSupplier";
import {
  SupplierPayFlow,
  type SupplierPaymentInfo,
} from "./SupplierPayFlow";

/**
 * M.Ton quantity auto-decimal — lorries are weighed in two-digit
 * tonnage, so the decimal point lands after the first two digits as
 * the user types: 23900 → 23.900  12500 → 12.500  2350 → 23.50.
 * Extra digits keep flowing after the decimal point. Applies ONLY to
 * the M.Ton Quantity input — KG mode and the Rate field stay plain
 * numeric entry.
 */
function formatTonQuantity(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  // A leading zero only clutters the integer part once decimals begin.
  if (digits.length > 2) digits = digits.replace(/^0+/, "") || "0";
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}.${digits.slice(2)}`;
}

export function PurchaseQuantityCard({purchaseQty,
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
  tripId,
  onPurchasePaid,
  children,
  withIcons,
  showPayNow = true,
}: {
  /** Pay Now button — shown only on the Loading sheet, never on Add Trip. */
  showPayNow?: boolean;
  /** Registration-style inputs with leading icons (Add Trip page). */
  withIcons?: boolean;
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
  /** Trip being started/edited — a successful supplier payment is saved
   *  onto it immediately. Absent on the create form. */
  tripId?: string;
  /** Create-form host merges this into its own save payload. */
  onPurchasePaid?: (info: SupplierPaymentInfo) => void;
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

  // ── Pay Now — OUTGOING supplier payment only ─────────────────────
  // Opens the QR-scan → confirm → UPI-intent flow (SupplierPayFlow).
  // The amount is ALWAYS the exact Total Cost shown in this pill
  // (Quantity × Rate) — it is never edited inside the payment flow.
  const toast = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const isSupplier = useIsSupplier();

  const onPayNow = () => {
    if (purchaseAmount <= 0) {
      toast.error("Enter quantity and rate first");
      return;
    }
    setPayOpen(true);
  };

  return (
    <View style={styles.groupCard}>
      <View style={styles.unitRow}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <View
            style={[
              styles.groupBadge,
              {
                backgroundColor: colors.warning,
                marginBottom: 0,
              },
            ]}
          >
            <Text style={styles.groupBadgeText}>PURCHASE QUANTITY</Text>
          </View>
          {/* ⓘ — moved OUT of the badge so it sits clearly beside the
              title, exactly like the SALE QUANTITY header (same 18px
              outline icon, same colour, same spacing). Tap toggles the
              helper note; badge colour/layout untouched. */}
          <Pressable
            testID="purchase-info-icon"
            onPress={() => setShowPurchaseInfo((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Purchase quantity details"
            style={{ marginLeft: 8 }}
          >
            <Ionicons
              name="information-circle-outline"
              size={18}
              color={colors.brandPrimary}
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
            label="Weight Slip"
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
            icon={withIcons ? "scale-outline" : undefined}
            label={weightUnit === "kg" ? "Quantity (KG) *" : "Quantity (Ton) *"}
            placeholder="0.00"
            value={purchaseQty}
            onChangeText={(v) =>
              onChangePurchaseQty(
                // M.Ton entry auto-places the decimal after the first
                // two digits (23900 → 23.900). KG entry is untouched.
                weightUnit === "ton" ? formatTonQuantity(v) : v,
              )
            }
            keyboardType="decimal-pad"
            mono
            error={qtyError}
          />
        </View>
        <View style={{ width: spacing.md }} />
        <View style={{ flex: 1 }}>
          <Field
            testID="add-trip-purchase-rate"
            icon={withIcons ? "pricetag-outline" : undefined}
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
        <Text
          testID="add-trip-purchase-amount"
          style={[styles.totalPillValue, { color: "#92400E", flexShrink: 1 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {formatCurrency(purchaseAmount)}
        </Text>
      </View>
      {/* Pay Now — full-width green button BELOW the Total Cost box
          (client request, Oct 2026: moved out of the pill so the pill
          shows only the label + amount). Same payment flow, unchanged.
          Not offered to Material Suppliers. */}
      {!isSupplier && showPayNow ? (
      <Pressable
        testID="pay-now-btn"
        onPress={onPayNow}
        style={({ pressed }) => [
          styles.payNowBtn,
          pressed && { opacity: 0.85 },
        ]}
      >
        <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
        <Text style={styles.payNowText}>Pay Now</Text>
      </Pressable>
      ) : null}
      {children}
      {/* Pay Now — scan the supplier's UPI QR, confirm payee + amount,
          then fire the standard UPI intent. Strictly an OUTGOING
          supplier payment; nothing here collects money. */}
      <SupplierPayFlow
        visible={payOpen}
        amount={purchaseAmount}
        tripId={tripId}
        onClose={() => setPayOpen(false)}
        onPaid={onPurchasePaid}
      />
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
  // Full-width green Pay Now (moved out of the Total Cost pill, Oct
  // 2026): 48px thumb-friendly height, centered wallet icon + label.
  payNowBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.success,
    borderRadius: 12,
    minHeight: 48,
    marginTop: spacing.sm,
  },
  payNowText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});
