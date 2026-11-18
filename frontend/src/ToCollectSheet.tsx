// "How To Collect is made" bottom sheet (Home → To Collect). Every line is
// a real total; together they add up exactly to the To Collect amount.
import { Pressable, StyleSheet, View } from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { formatCurrency } from "./store";
import { colors, monoFont, spacing } from "./theme";

export type ToCollectParts = {
  gstBilled: number;
  bosSales: number;
  gstPending: number;
  opening: number;
  advance: number;
  received: number;
  creditNotes: number;
  overpaid: number;
  toCollect: number;
};

export function ToCollectSheet({
  visible,
  parts,
  onClose,
  onViewCustomers,
}: {
  visible: boolean;
  parts: ToCollectParts;
  onClose: () => void;
  onViewCustomers: () => void;
}) {
  const insets = useSafeAreaInsets();
  const lines: { label: string; amt: number; sign: "+" | "−"; key: string }[] = [
    { key: "gst", label: "GST Billed", amt: parts.gstBilled, sign: "+" },
    { key: "bos", label: "BOS Sales", amt: parts.bosSales, sign: "+" },
    { key: "pending", label: "GST trips not yet invoiced", amt: parts.gstPending, sign: "+" },
    { key: "opening", label: "Opening balance (old dues)", amt: parts.opening, sign: "+" },
    { key: "advance", label: "Advance paid by customers", amt: parts.advance, sign: "−" },
    { key: "received", label: "Received payments", amt: parts.received, sign: "−" },
    { key: "cn", label: "Credit notes", amt: parts.creditNotes, sign: "−" },
    { key: "over", label: "Extra paid by customers (not owed)", amt: parts.overpaid, sign: "+" },
  ].filter((l) => l.key === "gst" || l.key === "bos" || l.key === "received" || Math.abs(l.amt) > 0.004) as any;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} testID="to-collect-sheet-backdrop" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} testID="to-collect-sheet">
          <View style={styles.grabber} />
          <Text style={styles.title}>How To Collect is calculated</Text>
          {lines.map((l) => (
            <View key={l.key} style={styles.row} testID={`to-collect-line-${l.key}`}>
              <Text style={styles.lbl}>{l.label}</Text>
              <Text style={[styles.amt, l.sign === "−" && { color: colors.success }]}>
                {l.sign} {formatCurrency(l.amt)}
              </Text>
            </View>
          ))}
          <View style={[styles.row, styles.totalRow]}>
            <Text style={styles.totalLbl}>To Collect</Text>
            <Text style={styles.totalAmt} testID="to-collect-sheet-total">{formatCurrency(parts.toCollect)}</Text>
          </View>
          <Pressable
            testID="to-collect-view-customers"
            onPress={() => {
              onClose();
              setTimeout(onViewCustomers, 60);
            }}
            style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.btnText}>View customer dues</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  title: { fontSize: 16, fontWeight: "700", color: colors.onSurface, marginBottom: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 40, gap: spacing.md },
  lbl: { flex: 1, fontSize: 14, color: colors.onSurfaceSecondary },
  amt: { fontSize: 14, fontWeight: "600", color: colors.onSurface, fontFamily: monoFont },
  totalRow: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.xs, minHeight: 48 },
  totalLbl: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  totalAmt: { fontSize: 16, fontWeight: "700", color: colors.onSurface, fontFamily: monoFont },
  btn: { height: 48, borderRadius: 12, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: spacing.md },
  btnText: { color: colors.onBrand, fontSize: 15, fontWeight: "600" },
});
