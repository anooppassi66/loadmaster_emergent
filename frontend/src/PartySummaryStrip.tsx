import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, monoFont, spacing } from "./theme";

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
      <Text style={styles.label} numberOfLines={1}>{label}</Text>
      <Text style={[styles.amount, { color: tone }]} numberOfLines={1} testID={testID ? `${testID}-amount` : undefined}>
        {amount}
      </Text>
      <View style={{ flex: 1 }} />
      <View style={[styles.duePill, active && styles.duePillOn]}>
        <Text style={[styles.due, active && styles.dueOn]} numberOfLines={1}>
          {[String(due), " ", "due"]}
        </Text>
        <Ionicons name={active ? "close" : "chevron-forward"} size={14} color={active ? colors.brand : colors.muted} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Plain line on the page background (no box) — reads as a summary,
  // not as another card in the list.
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    marginBottom: spacing.sm,
  },
  stripOn: {},
  label: { fontSize: 14, fontWeight: "500", color: colors.onSurfaceSecondary },
  amount: { fontSize: 18, fontWeight: "800", fontFamily: monoFont },
  duePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 32,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 999,
  },
  duePillOn: { backgroundColor: colors.brandTertiary },
  due: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  dueOn: { color: colors.brand },
});
