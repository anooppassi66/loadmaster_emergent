import React, { useEffect } from "react";
import { Modal, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

/** Short "saved" confirmation — card fades in, green tick pops. */
export function SaveSuccessOverlay({
  visible,
  title,
  subtitle,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
}) {
  const card = useSharedValue(0);
  const tick = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      card.value = 0;
      tick.value = 0;
      return;
    }
    card.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) });
    tick.value = withDelay(120, withSpring(1, { damping: 9, stiffness: 180 }));
  }, [visible, card, tick]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: card.value,
    transform: [{ scale: 0.9 + card.value * 0.1 }],
  }));
  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.value,
    transform: [{ scale: tick.value }],
  }));

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={() => {}}>
      <View style={styles.backdrop} testID="save-success-overlay">
        <Animated.View style={[styles.card, cardStyle]}>
          <Animated.View style={[styles.circle, tickStyle]}>
            <Ionicons name="checkmark" size={40} color="#FFFFFF" />
          </Animated.View>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.sub}>{subtitle}</Text> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    // Opaque so only the card shows (the form behind flips to "Edit" mode).
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    minWidth: 240,
    maxWidth: 300,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  circle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  sub: { fontSize: 13, fontWeight: "500", color: colors.muted, textAlign: "center" },
});
