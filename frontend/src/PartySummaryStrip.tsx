import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, monoFont, radius, spacing } from "./theme";

/** One-line total at the top of a Parties list — same on Customers
 *  ("You'll Get") and Suppliers ("You'll Pay"). Tap toggles a
 *  "due only" filter on the list below. */
export function PartySummaryStrip({
  label,
  amount,
  due,
  tone,
  active,
  onPress,
  testID,
}: {
  label: string;
  amount: string;
  due: number;
  tone: string;
  active?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      style={({ pressed }) => [styles.strip, active && styles.stripOn, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      <Text style={[styles.amount, { color: tone }]} numberOfLines={1} testID={testID ? `${testID}-amount` : undefined}>
        {amount}
      </Text>
      <View style={{ flex: 1 }} />
      <Text style={styles.due} numberOfLines={1}>
        {[String(due), " ", "due"]}
      </Text>
      <Ionicons name={active ? "close-circle" : "chevron-forward"} size={16} color={active ? colors.brandPrimary : colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  stripOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { fontSize: 13.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  amount: { fontSize: 16, fontWeight: "800", fontFamily: monoFont },
  due: { fontSize: 12.5, fontWeight: "600", color: colors.muted },
});
