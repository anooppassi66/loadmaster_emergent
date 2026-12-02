import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Modal, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { useActiveLoading } from "./globalLoading";
import { useAppLocked } from "./appLockState";

/** Delay before the card appears, so instant actions never flash it. */
const SHOW_DELAY_MS = 300;

/**
 * App-wide Loading Popup. Taps are blocked immediately while any
 * process runs (prevents duplicate requests); the visible card only
 * fades in if the process takes longer than SHOW_DELAY_MS.
 */
export function GlobalLoadingOverlay() {
  const active = useActiveLoading();
  const appLocked = useAppLocked();
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState("Please wait...");
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (active) setMessage(active.message);
  }, [active]);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      fade.setValue(0);
      return;
    }
    const t = setTimeout(() => {
      setVisible(true);
      Animated.timing(fade, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    }, SHOW_DELAY_MS);
    return () => clearTimeout(t);
    // only re-arm when a process starts/stops, not on message change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!active]);

  if (!active) return null;
  // PIN lock showing → nothing (not even the spinner) above it.
  if (appLocked) return null;
  // Before the delay: an invisible layer just blocks taps. After: a
  // transparent Modal so the popup also shows above open sheets.
  if (!visible) {
    return <View style={StyleSheet.absoluteFill} pointerEvents="auto" testID="global-loading-blocker" />;
  }
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => {}}>
      <Animated.View style={[styles.backdrop, { opacity: fade }]}>
        <View style={styles.card} testID="global-loading-popup" accessibilityLiveRegion="polite">
          <ActivityIndicator size="large" color={colors.brandPrimary} />
          <Text style={styles.title} testID="global-loading-message">
            {message}
          </Text>
          {message !== "Please wait..." ? <Text style={styles.sub}>Please wait...</Text> : null}
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    minWidth: 190,
    maxWidth: 280,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    alignItems: "center",
    gap: spacing.sm,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  sub: { fontSize: 12.5, color: colors.muted, fontWeight: "600" },
});
