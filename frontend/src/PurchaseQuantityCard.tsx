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
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import * as IntentLauncher from "expo-intent-launcher";
import { colors, monoFont, radius, spacing } from "./theme";
import { Field } from "./ui";
import { BillPhotoField } from "./BillPhotoField";
import { formatCurrency, getMyAdminScope } from "./store";
import { apiGetBusinessSettings } from "./api";
import { useToast } from "./Toast";

/**
 * M.Ton quantity auto-decimal — lorries are weighed in two-digit
 * tonnage, so the decimal point lands after the first two digits as
 * the user types: 23900 → 23.900 · 12500 → 12.500 · 2350 → 23.50.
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

  // ── Pay Now (UPI) ────────────────────────────────────────────────
  // Real UPI deep-links only. The amount is ALWAYS the exact Total Cost
  // shown in the pill (Quantity × Rate, 2dp). Android fires the proper
  // package-targeted VIEW intent — PhonePe: com.phonepe.app, Google Pay:
  // com.google.android.apps.nbu.paisa.user; "Scanner" fires the generic
  // upi:// intent so any installed UPI app's scan flow can handle it.
  // iOS falls back to the apps' own URL schemes (phonepe://, tez://).
  // If nothing can handle the intent → "Payment app not installed."
  const toast = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [payBusy, setPayBusy] = useState<"scanner" | "phonepe" | "gpay" | null>(
    null,
  );

  const onPayNow = () => {
    if (purchaseAmount <= 0) {
      toast.error("Enter quantity and rate first");
      return;
    }
    setPayOpen(true);
  };

  const onPickPayment = async (target: "scanner" | "phonepe" | "gpay") => {
    if (payBusy) return;
    setPayBusy(target);
    try {
      // Payee details come from Business Settings → UPI ID (editable per
      // tenant). Offline / unset → the apps still open with the amount
      // pre-filled and let the user pick the payee.
      let vpa = "";
      let payee = "";
      try {
        const scope = await getMyAdminScope();
        const s = await apiGetBusinessSettings(scope);
        vpa = (s?.upiId || "").trim();
        payee = (s?.businessName || "").trim();
      } catch {
        /* offline — proceed without payee prefill */
      }
      const params = new URLSearchParams();
      if (vpa) params.set("pa", vpa);
      if (payee) params.set("pn", payee);
      params.set("am", purchaseAmount.toFixed(2)); // exact Total Cost
      params.set("cu", "INR");
      params.set("tn", "Trip purchase payment");
      const upiUrl = `upi://pay?${params.toString()}`;
      if (Platform.OS === "android") {
        // Native app: proper package-targeted VIEW intent.
        const packageName =
          target === "phonepe"
            ? "com.phonepe.app"
            : target === "gpay"
              ? "com.google.android.apps.nbu.paisa.user"
              : undefined;
        await IntentLauncher.startActivityAsync(
          "android.intent.action.VIEW",
          packageName ? { data: upiUrl, packageName } : { data: upiUrl },
        );
        setPayOpen(false);
      } else if (Platform.OS === "web") {
        // Android Chrome CAN hand UPI links to installed apps — an
        // intent:// URL targets the exact app (PhonePe / GPay), a bare
        // upi:// URL opens the system chooser (Scanner). iOS browsers
        // use the apps' own schemes.
        const qs = params.toString();
        const isAndroidBrowser =
          typeof navigator !== "undefined" &&
          /Android/i.test(navigator.userAgent);
        let url: string;
        if (isAndroidBrowser) {
          const pkg =
            target === "phonepe"
              ? "com.phonepe.app"
              : target === "gpay"
                ? "com.google.android.apps.nbu.paisa.user"
                : null;
          url = pkg
            ? `intent://pay?${qs}#Intent;scheme=upi;package=${pkg};end`
            : `upi://pay?${qs}`;
        } else {
          url =
            target === "phonepe"
              ? `phonepe://pay?${qs}`
              : target === "gpay"
                ? `tez://upi/pay?${qs}`
                : `upi://pay?${qs}`;
        }
        window.location.href = url;
        setPayOpen(false);
        // Hand-off heuristic: when a payment app takes over, the browser
        // tab backgrounds within a moment. Still visible after 1.8s →
        // nothing handled the link → the spec'd "not installed" message.
        setTimeout(() => {
          if (document.visibilityState === "visible") {
            toast.error("Payment app not installed.");
          }
        }, 1800);
      } else {
        const schemeUrl =
          target === "phonepe"
            ? upiUrl.replace("upi://", "phonepe://")
            : target === "gpay"
              ? upiUrl.replace("upi://pay", "tez://upi/pay")
              : upiUrl;
        const can = await Linking.canOpenURL(schemeUrl).catch(() => false);
        if (!can) throw new Error("not-installed");
        await Linking.openURL(schemeUrl);
        setPayOpen(false);
      }
    } catch {
      toast.error("Payment app not installed.");
    } finally {
      setPayBusy(null);
    }
  };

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
        <View style={styles.totalRight}>
          <Text
            testID="add-trip-purchase-amount"
            style={[styles.totalPillValue, { color: "#92400E", flexShrink: 1 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatCurrency(purchaseAmount)}
          </Text>
          {/* Pay Now — opens the small Scanner / PhonePe / Google Pay
              chooser; pure addition, nothing else in the pill changed. */}
          <Pressable
            testID="pay-now-btn"
            onPress={onPayNow}
            hitSlop={6}
            style={({ pressed }) => [
              styles.payNowBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="wallet-outline" size={12} color="#FFFFFF" />
            <Text style={styles.payNowText}>Pay Now</Text>
          </Pressable>
        </View>
      </View>
      {children}
      {/* Pay Now chooser — small centered popup, no page navigation. */}
      <Modal
        visible={payOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPayOpen(false)}
      >
        <View style={styles.payBackdrop}>
          <Pressable
            testID="pay-now-backdrop"
            style={StyleSheet.absoluteFill}
            onPress={() => setPayOpen(false)}
          />
          <View style={styles.payCard} testID="pay-now-popup">
            <Text style={styles.payTitle}>
              Pay {formatCurrency(purchaseAmount)}
            </Text>
            <Text style={styles.paySub}>Select payment app</Text>
            {(
              [
                { key: "scanner", label: "Scanner", icon: "scan-outline", tint: colors.brand },
                { key: "phonepe", label: "PhonePe", icon: "phone-portrait-outline", tint: "#5F259F" },
                { key: "gpay", label: "Google Pay", icon: "logo-google", tint: "#1A73E8" },
              ] as const
            ).map((o) => (
              <Pressable
                key={o.key}
                testID={`pay-option-${o.key}`}
                onPress={() => onPickPayment(o.key)}
                disabled={payBusy !== null}
                style={({ pressed }) => [
                  styles.payOption,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View
                  style={[styles.payOptionIcon, { backgroundColor: `${o.tint}1A` }]}
                >
                  {payBusy === o.key ? (
                    <ActivityIndicator size={16} color={o.tint} />
                  ) : (
                    <Ionicons name={o.icon} size={18} color={o.tint} />
                  )}
                </View>
                <Text style={styles.payOptionText}>{o.label}</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.muted} />
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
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
  totalRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  payNowBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.success,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  payNowText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
  },
  payBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  payCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  payTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
  },
  paySub: {
    fontSize: 11,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
    marginBottom: spacing.sm,
  },
  payOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  payOptionIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  payOptionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
  },
});
