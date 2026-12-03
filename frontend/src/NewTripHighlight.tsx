import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import * as Haptics from "expo-haptics";
import { Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { AppText as Text } from "./AppText";
import { spacing } from "./theme";

const BADGE_MS = 3500;
const FADE_IN_MS = 350;
const TINT_MS = 2500;
/** Delete fade + collapse length — callers wait this long before removing the row. */
export const CARD_FADE_OUT_MS = 320;
const haptic = (kind: "success" | "light") => {
  if (Platform.OS === "web") return;
  (kind === "success"
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
  ).catch(() => {});
};
export const waitCardFadeOut = () =>
  new Promise<void>((r) => setTimeout(r, CARD_FADE_OUT_MS));

// ONE animation system for every Trip / Invoice card:
//  • active   → fade-in + 8px slide-down + 2.5s soft green tint/left accent + "✓ New" badge
//               + success haptic (add / convert / Draft→Sent)
//  • removing → fade + slight shrink + height collapse so the cards below
//               glide up (no jump) + light haptic; caller removes the row after
// 250–350ms, no bounce or zoom.
// Optional `scrollRef` + `contentRef`: scrolls a plain ScrollView so the
// highlighted card is visible (contentRef = the View wrapping its content).
export function NewTripHighlight({
  active,
  removing = false,
  children,
  scrollRef,
  contentRef,
  showBadge = true,
  quiet = false,
  tintShape,
  badgeStyle,
}: {
  /** Re-positions the "✓ New" badge (e.g. inside full-width list rows). */
  badgeStyle?: StyleProp<ViewStyle>;
  /** Overrides the green wash's inset/radius so it fits the card exactly. */
  tintShape?: StyleProp<ViewStyle>;
  active: boolean;
  removing?: boolean;
  children: ReactNode;
  /** Kept for call-site compatibility (border flash removed). */
  bottomInset?: number;
  scrollRef?: RefObject<ScrollView | null>;
  contentRef?: RefObject<View | null>;
  /** "✓ New" badge — off when highlighting an existing row (deep link). */
  showBadge?: boolean;
  /** No haptic (date headings collapsing alongside their last card). */
  quiet?: boolean;
}) {
  // A card that MOUNTS as new starts invisible (no full-opacity frame).
  const opacity = useSharedValue(active ? 0 : 1);
  const shift = useSharedValue(active ? -8 : 0);
  const tint = useSharedValue(0);
  const scale = useSharedValue(1);
  // Measured height → animated to 0 on delete (-1 = natural height).
  const measured = useRef(0);
  const height = useSharedValue(-1);
  const [badgeDone, setBadgeDone] = useState(false);
  const badge = active && showBadge && !badgeDone;
  const selfRef = useRef<View>(null);
  const mountedAt = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (mountedAt.current === null) mountedAt.current = Date.now();
    // Mounted moments ago (list just reloaded) → treat as a fresh card.
    const fresh = Date.now() - mountedAt.current < 1000;
    if (!active) return;
    // Already on screen (e.g. Draft → Sent): soft dip instead of a blink.
    opacity.set(fresh ? 0 : 0.4);
    opacity.set(withTiming(1, { duration: FADE_IN_MS, easing: Easing.out(Easing.quad) }));
    if (fresh) {
      shift.set(-8);
      shift.set(withTiming(0, { duration: FADE_IN_MS, easing: Easing.out(Easing.cubic) }));
    }
    tint.set(1);
    tint.set(withTiming(0, { duration: TINT_MS, easing: Easing.in(Easing.quad) }));
    haptic("success");
    const t = setTimeout(() => setBadgeDone(true), BADGE_MS);
    return () => {
      clearTimeout(t);
      setBadgeDone(false);
    };
  }, [active, opacity, shift, tint]);

  useEffect(() => {
    if (removing) {
      if (!quiet) haptic("light");
      const ease = Easing.inOut(Easing.quad);
      opacity.set(withTiming(0, { duration: 220, easing: Easing.in(Easing.quad) }));
      scale.set(withTiming(0.97, { duration: 220, easing: ease }));
      if (measured.current > 0) {
        height.set(measured.current);
        height.set(withTiming(0, { duration: CARD_FADE_OUT_MS - 40, easing: ease }));
      }
    } else {
      height.set(-1);
      scale.set(1);
      if (!active) opacity.set(1);
    }
  }, [removing, active, opacity, scale, height, quiet]);

  useEffect(() => {
    if (!active || !scrollRef || !contentRef) return;
    const t = setTimeout(() => {
      const node = selfRef.current;
      const parent = contentRef.current;
      if (!node || !parent) return;
      try {
        node.measureLayout(
          parent as any,
          (_x, y) => scrollRef.current?.scrollTo({ y: Math.max(0, y - 120), animated: true }),
          () => {},
        );
      } catch {
        /* layout not ready — the card still fades in */
      }
    }, 200);
    return () => clearTimeout(t);
  }, [active, scrollRef, contentRef]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: shift.value }, { scale: scale.value }],
    ...(height.value >= 0 ? { height: height.value, overflow: "hidden" as const } : null),
  }));
  const tintStyle = useAnimatedStyle(() => ({ opacity: tint.value }));

  return (
    <Animated.View
      ref={selfRef as any}
      style={style}
      onLayout={(e) => {
        if (!removing) measured.current = e.nativeEvent.layout.height;
      }}
      pointerEvents={removing ? "none" : "auto"}
      testID={removing ? "card-fading-out" : undefined}
    >
      {children}
      {active ? (
        <Animated.View pointerEvents="none" style={[styles.tint, tintShape, tintStyle]} testID="trip-new-tint" />
      ) : null}
      {badge ? (
        <Animated.View
          entering={FadeIn.duration(250)}
          exiting={FadeOut.duration(300)}
          pointerEvents="none"
          style={[styles.badge, badgeStyle]}
          testID="trip-new-badge"
        >
          <Text style={styles.badgeText}>✓ New</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Soft green wash over a freshly added card; fades out in 1s.
  tint: {
    ...StyleSheet.absoluteFillObject,
    bottom: spacing.sm,
    borderRadius: 12,
    backgroundColor: "rgba(22,163,74,0.08)",
    // Thin green accent on the left edge, fades with the wash.
    borderLeftWidth: 3,
    borderLeftColor: "#16A34A",
  },
  badge: {
    position: "absolute",
    top: -8,
    left: spacing.md,
    // Darker green so the small white text stays readable (≥4.5:1).
    backgroundColor: "#15803D",
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
});

export const NEW_TRIP_FLASH_MS = BADGE_MS;
