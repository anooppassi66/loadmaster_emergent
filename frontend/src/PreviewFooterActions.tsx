import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { useLoadingPopup } from "./globalLoading";
import { colors, radius, spacing } from "./theme";

/** Invoice preview footer — identical on Customer Ledger and Invoices page:
 *  [ Record Payment ] [ Share to Customer (WhatsApp) ], equal width. */
export function PreviewFooterActions({
  bottomInset,
  onShare,
  onRecordPayment,
}: {
  bottomInset: number;
  onShare: () => void | Promise<void>;
  /** Omitted → only the Share button is shown (e.g. fully paid invoice). */
  onRecordPayment?: () => void;
}) {
  const [sharing, setSharing] = useState(false);
  useLoadingPopup(sharing, "Generating PDF...");
  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      await onShare();
    } finally {
      setSharing(false);
    }
  };
  return (
    <View style={[s.footer, { paddingBottom: Math.max(bottomInset, spacing.md) }]}>
      {onRecordPayment ? (
        <Pressable
          testID="invoice-preview-record-payment"
          onPress={onRecordPayment}
          style={({ pressed }) => [s.btn, s.payBtn, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
        >
          <Ionicons name="cash-outline" size={17} color={colors.brand} />
          <Text style={[s.text, { color: colors.brand }]} numberOfLines={1}>Record Payment</Text>
        </Pressable>
      ) : null}
      <Pressable
        testID="ledger-pdf-share-btn"
        onPress={share}
        disabled={sharing}
        style={({ pressed }) => [s.btn, s.shareBtn, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
      >
        <Ionicons name="logo-whatsapp" size={17} color="#FFFFFF" />
        <Text style={[s.text, { color: "#FFFFFF" }]} numberOfLines={1}>Share to Customer</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  btn: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  payBtn: { backgroundColor: colors.surface, borderColor: colors.brand },
  shareBtn: { backgroundColor: "#25D366", borderColor: "#25D366" }, // WhatsApp brand green
  text: { fontSize: 13.5, fontWeight: "800", letterSpacing: 0.2 },
});
