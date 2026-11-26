// One primary floating action button for the whole app (Khatabook-style):
// solid brand pill, "+" icon, short bold label, 48px tall, soft shadow.
// Used by Add New Customer, Add New Trip, Create New Trip and New Bill.
// While the list scrolls DOWN it shrinks to a round "+" (cards stay
// visible); scrolling UP or reaching the top brings the label back.

import Ionicons from "@react-native-vector-icons/ionicons";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { AppText as Text } from "./AppText";
import { animateFabLabel, useFabPress } from "./fabMotion";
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
  // Same motion as the Home Notes FAB (see fabMotion.ts).
  const lbl = useRef(new Animated.Value(collapsed ? 0 : 1)).current;
  useEffect(() => animateFabLabel(lbl, !collapsed), [collapsed, lbl]);
  const press = useFabPress();
  return (
    <Animated.View style={[!inline && [styles.floating, { bottom }], { transform: [{ scale: press.scale }] }, style]}>
      <Pressable
        testID={testID}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={4}
        style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
      >
        {/* Fixed icon + padding (like the Notes FAB) so only the label folds — no snap. */}
        <Ionicons name="add" size={20} color={colors.onBrand} />
        <Animated.View
          style={{
            overflow: "hidden",
            maxWidth: lbl.interpolate({ inputRange: [0, 1], outputRange: [0, 240] }),
            marginLeft: lbl.interpolate({ inputRange: [0, 1], outputRange: [0, 8] }),
            marginRight: lbl.interpolate({ inputRange: [0, 1], outputRange: [0, 6] }),
            opacity: lbl,
          }}
        >
          <Text style={styles.text} numberOfLines={1}>
            {label}
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fab: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 48,
    minWidth: 48,
    paddingLeft: 14,
    paddingRight: 14,
    borderRadius: 24,
    backgroundColor: colors.brand, // navy — same as the Home Notes FAB
    shadowColor: "#0F172A",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  floating: { position: "absolute", right: spacing.lg },
  pressed: { opacity: 0.9 },
  text: { color: colors.onBrand, fontSize: 15, fontWeight: "700", letterSpacing: 0.2 },
});
