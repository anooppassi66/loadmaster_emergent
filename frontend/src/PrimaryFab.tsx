// One primary floating action button for the whole app (Khatabook-style):
// solid brand pill, "+" icon, short bold label, 48px tall, soft shadow.
// Used by Add New Customer, Add New Trip, Create New Trip and New Bill.
import Ionicons from "@react-native-vector-icons/ionicons";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

export function PrimaryFab({
  label,
  onPress,
  testID,
  bottom = spacing.lg,
  inline = false,
  style,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  /** Distance from the screen bottom (add safe-area inset on stack screens). */
  bottom?: number;
  /** Render in normal flow (e.g. inside a row of FABs) instead of floating. */
  inline?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.fab,
        !inline && [styles.floating, { bottom }],
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name="add" size={20} color={colors.onBrand} />
      <Text style={styles.text} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 48,
    paddingLeft: 16,
    paddingRight: 20,
    borderRadius: 24,
    backgroundColor: colors.brandPrimary,
    shadowColor: "#0F172A",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  floating: { position: "absolute", right: spacing.lg },
  pressed: { opacity: 0.92, transform: [{ scale: 0.97 }] },
  text: { color: colors.onBrand, fontSize: 15, fontWeight: "700", letterSpacing: 0.2 },
});
