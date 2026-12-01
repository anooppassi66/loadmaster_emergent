import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { Modal } from "./AppModal";
import { PdfDisplaySettings } from "./PdfDisplaySettings";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";

type Biz = {
  name: string;
  address: string;
  gstin: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
};

/** Create Invoice → "Invoice PDF Settings" quick sheet. No settings of its
 *  own: the header option reuses PdfDisplaySettings (same saved value as
 *  My Profile) and business / bank details link to Business Settings, so
 *  there is still ONE source of truth. */
export function InvoicePdfSettingsSheet({
  visible,
  onClose,
  biz,
  isQuote = false,
}: {
  visible: boolean;
  onClose: () => void;
  biz: Biz;
  isQuote?: boolean;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const winH = useWindowDimensions().height;
  const openBusiness = () => {
    onClose();
    router.push("/business-settings");
  };
  const acct = biz.bankAccountNumber ? `A/C ••••${biz.bankAccountNumber.slice(-4)}` : "";
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} testID="inv-pdf-settings-backdrop" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md, maxHeight: winH * 0.85 }]} testID="inv-pdf-settings-sheet">
        <View style={styles.grabber} />
        <View style={styles.head}>
          <Text style={styles.title}>{isQuote ? "Quote PDF Settings" : "Invoice PDF Settings"}</Text>
          <Pressable onPress={onClose} hitSlop={12} style={styles.close} testID="inv-pdf-settings-close" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.onSurface} />
          </Pressable>
        </View>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          <PdfDisplaySettings framed />

          <Pressable onPress={openBusiness} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} testID="inv-pdf-business">
            <Ionicons name="business-outline" size={20} color={colors.onSurfaceSecondary} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>Business Details</Text>
              <Text style={styles.rowSub} numberOfLines={2}>
                {[biz.name, biz.gstin ? `GSTIN ${biz.gstin}` : "", biz.address].filter(Boolean).join("  ") || "Not set"}
              </Text>
            </View>
            <Text style={styles.edit}>Edit</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.brandPrimary} />
          </Pressable>

          <Pressable onPress={openBusiness} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} testID="inv-pdf-bank">
            <Ionicons name="card-outline" size={20} color={colors.onSurfaceSecondary} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle}>Bank Details on PDF</Text>
              <Text style={styles.rowSub} numberOfLines={2}>
                {[biz.bankName, acct, biz.bankIfsc ? `IFSC ${biz.bankIfsc}` : ""].filter(Boolean).join("  ") || "Not set"}
              </Text>
            </View>
            <Text style={styles.edit}>Edit</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.brandPrimary} />
          </Pressable>
          <Text style={styles.note}>Your {isQuote ? "quote" : "invoice"} entries stay safe while you edit settings.</Text>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: {
    backgroundColor: colors.surfaceSecondary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  head: { flexDirection: "row", alignItems: "center", marginBottom: spacing.md },
  title: { flex: 1, fontSize: 16, fontWeight: "800", color: colors.onSurface },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
  },
  rowTitle: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  rowSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  edit: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  note: { fontSize: 12, color: colors.muted, textAlign: "center", marginTop: spacing.xs, marginBottom: spacing.sm },
});
