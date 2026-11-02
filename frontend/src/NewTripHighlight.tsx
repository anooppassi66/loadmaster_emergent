import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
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
const FADE_IN_MS = 400;
/** Delete fade-out length — callers wait this long before removing the row. */
export const CARD_FADE_OUT_MS = 300;
export const waitCardFadeOut = () =>
  new Promise<void>((r) => setTimeout(r, CARD_FADE_OUT_MS));

// ONE animation system for every Trip / Invoice card:
//  • active   → smooth fade-in + small "✓ New" badge (add / convert / Draft→Sent)
//  • removing → smooth fade-out (delete); caller removes the row afterwards
// No bounce, slide, zoom or border flash.
// Optional `scrollRef` + `contentRef`: scrolls a plain ScrollView so the
// highlighted card is visible (contentRef = the View wrapping its content).
export function NewTripHighlight({
  active,
  removing = false,
  children,
  scrollRef,
  contentRef,
  showBadge = true,
}: {
  active: boolean;
  removing?: boolean;
  children: ReactNode;
  /** Kept for call-site compatibility (border flash removed). */
  bottomInset?: number;
  scrollRef?: RefObject<ScrollView | null>;
  contentRef?: RefObject<View | null>;
  /** "✓ New" badge — off when highlighting an existing row (deep link). */
  showBadge?: boolean;
}) {
  // A card that MOUNTS as new starts invisible (no full-opacity frame).
  const opacity = useSharedValue(active ? 0 : 1);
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
    const t = setTimeout(() => setBadgeDone(true), BADGE_MS);
    return () => {
      clearTimeout(t);
      setBadgeDone(false);
    };
  }, [active, opacity]);

  useEffect(() => {
    if (removing) {
      opacity.set(withTiming(0, { duration: CARD_FADE_OUT_MS, easing: Easing.in(Easing.quad) }));
    } else if (!active) {
      opacity.set(1);
    }
  }, [removing, active, opacity]);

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

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      ref={selfRef as any}
      style={style}
      pointerEvents={removing ? "none" : "auto"}
      testID={removing ? "card-fading-out" : undefined}
    >
      {children}
      {badge ? (
        <Animated.View
          entering={FadeIn.duration(250)}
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
