// One motion system for every floating button (Home Notes FAB, PrimaryFab,
// FabSpeedDial). Calm and subtle: 200ms label fold, a soft 0.96 press dip
// that springs back, and a gentle spring for menus that rise above a FAB.
import { useRef } from "react";
import { Animated, Easing, Platform } from "react-native";
import * as Haptics from "expo-haptics";

export const FAB_LABEL_MS = 200;
export const FAB_LABEL_EASING = Easing.out(Easing.quad);
/** RN Animated spring for speed-dial menus (open / close). */
export const FAB_MENU_SPRING = { friction: 8, tension: 90 } as const;
/** Reanimated equivalent of FAB_MENU_SPRING. */
export const FAB_MENU_SPRING_RN = { damping: 16, stiffness: 140, mass: 1 } as const;
export const FAB_STAGGER_MS = 60;
export const FAB_PRESS_SCALE = 0.96;
/** Closing is a touch quicker than opening, same easing. */
export const FAB_CLOSE_MS = 160;
const nativeDriver = Platform.OS !== "web";

/** Press & release feel shared by all FABs: light haptic + soft scale dip. */
export function useFabPress() {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) =>
    Animated.spring(scale, { toValue: v, friction: 7, tension: 160, useNativeDriver: nativeDriver }).start();
  return {
    scale,
    onPressIn: () => {
      Haptics.selectionAsync().catch(() => {});
      to(FAB_PRESS_SCALE);
    },
    onPressOut: () => to(1),
  };
}

/** Label fold for the scroll-collapse (full pill ⇄ round button). */
export function animateFabLabel(v: Animated.Value, expanded: boolean) {
  Animated.timing(v, {
    toValue: expanded ? 1 : 0,
    duration: FAB_LABEL_MS,
    easing: FAB_LABEL_EASING,
    useNativeDriver: false,
  }).start();
}
