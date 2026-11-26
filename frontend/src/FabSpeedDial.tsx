import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { FAB_CLOSE_MS, FAB_LABEL_EASING, FAB_LABEL_MS, FAB_MENU_SPRING_RN, FAB_STAGGER_MS } from "./fabMotion";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, spacing } from "./theme";

export type SpeedDialAction = {
  key: string;
  label: string;
  icon: string;
  /** Tile colour — fixed brand tint, same in light & dark themes. */
  color: string;
  testID?: string;
  onPress: () => void;
};


/** Zoho-style floating create menu: dark overlay, options rise one by one
 *  above a round close button at the bottom-right. `actions[0]` sits
 *  closest to the close button. */
export function FabSpeedDial({
  visible,
  onClose,
  actions,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  actions: SpeedDialAction[];
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const p = useSharedValue(0);
  // Keep the modal mounted while the close animation plays.
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      p.value = withTiming(1, { duration: FAB_LABEL_MS, easing: FAB_LABEL_EASING });
    } else if (mounted) {
      p.value = withTiming(0, { duration: FAB_CLOSE_MS, easing: FAB_LABEL_EASING });
      const t = setTimeout(() => setMounted(false), FAB_CLOSE_MS + 10);
      return () => clearTimeout(t);
    }
  }, [visible, mounted, p]);

  const overlay = useAnimatedStyle(() => ({ opacity: p.value }));
  const closeBtn = useAnimatedStyle(() => ({
    transform: [{ rotate: `${(1 - p.value) * -90}deg` }],
  }));

  const pick = (a: SpeedDialAction) => {
    onClose();
    a.onPress();
  };

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill} testID={testID} pointerEvents={visible ? "auto" : "none"}>
        <Animated.View style={[StyleSheet.absoluteFill, s.overlay, overlay]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} testID={testID ? `${testID}-overlay` : undefined} />
        </Animated.View>
        <View
          pointerEvents="box-none"
          style={[s.stack, { bottom: insets.bottom + spacing.md, right: spacing.lg }]}
        >
          {actions
            .map((a, i) => <Item key={a.key} a={a} index={i} visible={visible} onPick={pick} />)
            .reverse()}
          <Animated.View style={closeBtn}>
            <Pressable
              testID={testID ? `${testID}-close` : undefined}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              style={({ pressed }) => [s.close, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="close" size={24} color={colors.onSurface} />
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
}

function Item({
  a,
  index,
  visible,
  onPick,
}: {
  a: SpeedDialAction;
  index: number;
  visible: boolean;
  onPick: (a: SpeedDialAction) => void;
}) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = visible
      ? withDelay(index * FAB_STAGGER_MS, withSpring(1, FAB_MENU_SPRING_RN))
      : withTiming(0, { duration: FAB_CLOSE_MS, easing: FAB_LABEL_EASING });
  }, [visible, index, v]);
  const st = useAnimatedStyle(() => ({
    opacity: Math.min(1, v.value),
    transform: [{ translateY: (1 - v.value) * 16 }],
  }));
  return (
    <Animated.View style={st}>
      <Pressable
        testID={a.testID}
        onPress={() => onPick(a)}
        accessibilityRole="button"
        accessibilityLabel={a.label}
        style={({ pressed }) => [s.item, pressed && { opacity: 0.8 }]}
      >
        <Text style={s.label} numberOfLines={1}>{a.label}</Text>
        <View style={[s.tile, { backgroundColor: a.color }]}>
          <Ionicons name={a.icon as any} size={20} color="#FFFFFF" />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  overlay: { backgroundColor: "rgba(15,23,42,0.85)" },
  stack: { position: "absolute", alignItems: "flex-end", gap: 12 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingRight: 6 },
  label: {
    fontSize: 15,
    fontWeight: "600",
    color: "#FFFFFF",
    letterSpacing: 0.2,
    textShadowColor: "rgba(0,0,0,0.35)",
    textShadowRadius: 4,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  close: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
});
