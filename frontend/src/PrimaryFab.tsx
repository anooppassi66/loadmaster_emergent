// One primary floating action button for the whole app (Khatabook-style):
// solid brand pill, "+" icon, short bold label, 48px tall, soft shadow.
// Used by Add New Customer, Add New Trip, Create New Trip and New Bill.
// While the list scrolls DOWN it shrinks to a round "+" (cards stay
// visible); scrolling UP or reaching the top brings the label back.

import Ionicons from "@react-native-vector-icons/ionicons";
import { useCallback, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { AppText as Text } from "./AppText";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { colors, spacing } from "./theme";

/** Scroll tracker for a list that owns a PrimaryFab — pass `onScroll`
 *  (with scrollEventThrottle={16}) to the list and `collapsed` to the FAB. */
export function useFabCollapse() {
  const [collapsed, setCollapsed] = useState(false);
  const lastY = useRef(0);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = y - lastY.current;
    if (y < 24) setCollapsed(false);
    else if (dy > 6) setCollapsed(true);
    else if (dy < -6) setCollapsed(false);
    lastY.current = y;
  }, []);
  return { collapsed, onScroll };
}

/** Bottom offset for FABs on bottom-tab screens — one standard 16px gap
 *  above the tab bar on every tab. */
export const TAB_FAB_BOTTOM = spacing.lg;

export function PrimaryFab({
  label,
  onPress,
  testID,
  bottom = spacing.lg,
  inline = false,
  collapsed = false,
  onTabs = false,
  style,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  /** Distance from the screen bottom (add safe-area inset on stack screens). */
  bottom?: number;
  /** Render in normal flow (e.g. inside a row of FABs) instead of floating. */
  inline?: boolean;
  /** Round "+" only (label hidden) — driven by useFabCollapse while scrolling. */
  collapsed?: boolean;
  /** Tab screens: one shared spot above the tab bar that clears the raised
   *  centre "Create Bill" button — every tab FAB sits at the same height. */
  onTabs?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  if (onTabs) bottom = TAB_FAB_BOTTOM;
  return (
    <Animated.View
      layout={LinearTransition.duration(200)}
      style={[!inline && [styles.floating, { bottom }], style]}
    >
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.fab, collapsed && styles.round, pressed && styles.pressed]}
    >
      <Ionicons name="add" size={collapsed ? 24 : 20} color={colors.onBrand} />
      {collapsed ? null : (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(100)}>
          <Text style={styles.text} numberOfLines={1}>
            {label}
          </Text>
        </Animated.View>
      )}
    </Pressable>
    </Animated.View>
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
    backgroundColor: colors.brand, // navy — same as the Home Notes FAB
    shadowColor: "#0F172A",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  round: { width: 48, paddingLeft: 0, paddingRight: 0 },
  floating: { position: "absolute", right: spacing.lg },
  pressed: { opacity: 0.92, transform: [{ scale: 0.97 }] },
  text: { color: colors.onBrand, fontSize: 15, fontWeight: "700", letterSpacing: 0.2 },
});
