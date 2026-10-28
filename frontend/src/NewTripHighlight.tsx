import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated, {
  FadeOut,
  SlideInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

const BADGE_MS = 3500;

// Wraps a trip card: when `active`, the card slides in from above, its
// border flashes green twice and a small "✓ New" badge shows briefly.
// Optional `scrollRef` + `contentRef`: scrolls a plain ScrollView so the
// highlighted card is visible (contentRef = the View wrapping its content).
export function NewTripHighlight({
  active,
  children,
  bottomInset = spacing.sm,
  scrollRef,
  contentRef,
  showBadge = true,
}: {
  active: boolean;
  children: ReactNode;
  bottomInset?: number;
  scrollRef?: RefObject<ScrollView | null>;
  contentRef?: RefObject<View | null>;
  /** "✓ New" badge — off when highlighting an existing row (deep link). */
  showBadge?: boolean;
}) {
  const glow = useSharedValue(0);
  const [badgeDone, setBadgeDone] = useState(false);
  const badge = active && showBadge && !badgeDone;
  const selfRef = useRef<View>(null);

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
        /* layout not ready — the card still flashes */
      }
    }, 200);
    return () => clearTimeout(t);
  }, [active, scrollRef, contentRef]);

  useEffect(() => {
    if (!active) return;
    glow.value = withDelay(
      250,
      withSequence(
        withTiming(1, { duration: 300 }),
        withTiming(0.2, { duration: 300 }),
        withTiming(1, { duration: 300 }),
        withTiming(0, { duration: 900 }),
      ),
    );
    const t = setTimeout(() => setBadgeDone(true), BADGE_MS);
    return () => clearTimeout(t);
  }, [active, glow]);

  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));

  if (!active) return <>{children}</>;

  return (
    <Animated.View ref={selfRef as any} entering={SlideInUp.springify().damping(16)}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={[styles.glow, { bottom: bottomInset }, glowStyle]}
      />
      {badge ? (
        <Animated.View
          exiting={FadeOut.duration(300)}
          pointerEvents="none"
          style={styles.badge}
          testID="trip-new-badge"
        >
          <Text style={styles.badgeText}>✓ New</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  glow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.success,
    opacity: 0,
  },
  badge: {
    position: "absolute",
    top: -8,
    left: spacing.md,
    backgroundColor: colors.success,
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
