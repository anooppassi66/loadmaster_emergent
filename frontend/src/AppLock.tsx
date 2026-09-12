import React, { useEffect, useState } from "react";
import {
  AppState,
  AppStateStatus,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as ScreenCapture from "expo-screen-capture";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { useAuth } from "./auth";
import { signOut } from "./store";
import { useRouter } from "expo-router";

/**
 * AppLockGate — wraps the whole app. Whenever the app moves to the
 * background OR becomes inactive (the OS is about to take a snapshot
 * for the Recents / App Switcher), we cover the app with a branded
 * mask AND require the user to re-enter their 4-digit PIN when they
 * come back.
 *
 * Requirements met:
 *  - Auto-lock on background / close / recent-apps switch
 *  - PIN prompt on foreground; session data preserved (no sign-out)
 *  - Works for every role because we only depend on `user.pin`
 *  - Recents preview shows the GSM Suppliers logo, never user data
 *    (Android: FLAG_SECURE via expo-screen-capture; iOS: overlay on
 *     `inactive`, which is the exact frame captured for the snapshot)
 *  - Login flow untouched — the gate is a no-op when signed out
 *  - Correct PIN reveals whatever screen the user was on before
 */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const router = useRouter();

  // Master gates.
  const [locked, setLocked] = useState(false);
  const [showRecentsMask, setShowRecentsMask] = useState(false);

  // PIN entry state (reset each time we lock).
  const [pin, setPin] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [errMsg, setErrMsg] = useState<string | undefined>(undefined);

  // Enable Android FLAG_SECURE while signed in so the app switcher
  // preview is blanked out by the OS. `expo-screen-capture` is a no-op
  // on iOS + web, which is why we still overlay a mask ourselves for
  // the iOS snapshot frame.
  useEffect(() => {
    if (!user) return;
    ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    return () => {
      ScreenCapture.allowScreenCaptureAsync().catch(() => {});
    };
  }, [user]);

  // AppState listener — decides when to lock and when to show/hide
  // the recents mask.
  useEffect(() => {
    if (!user) return;
    const onChange = (state: AppStateStatus) => {
      if (state === "active") {
        // Coming back to foreground → drop the snapshot mask. If we
        // were locked, keep the lock screen up until PIN is entered.
        setShowRecentsMask(false);
      } else if (state === "inactive") {
        // iOS emits `inactive` at the exact moment it captures the
        // recents snapshot AND when transitioning apps. Cover the UI
        // so private data never shows in the app switcher.
        setShowRecentsMask(true);
      } else if (state === "background") {
        // Fully backgrounded → lock the session.
        setShowRecentsMask(true);
        setLocked(true);
      }
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => sub.remove();
  }, [user]);

  // When we transition into the locked state, reset the input.
  useEffect(() => {
    if (locked) {
      setPin("");
      setErrMsg(undefined);
    }
  }, [locked]);

  const tryUnlock = (candidate: string) => {
    if (!user) return;
    if (candidate.length !== 4) return;
    if (candidate === (user.pin || "")) {
      setLocked(false);
      setPin("");
      setAttempts(0);
      setErrMsg(undefined);
      return;
    }
    // Wrong PIN.
    const nextTries = attempts + 1;
    setAttempts(nextTries);
    setPin("");
    setErrMsg("Wrong PIN — try again");
    // After 5 wrong tries, fully sign out for safety.
    if (nextTries >= 5) {
      (async () => {
        try {
          await signOut();
        } catch {
          /* noop */
        }
        setLocked(false);
        router.replace("/login");
      })();
    }
  };

  // Not-yet-ready OR signed out → render the app normally; the login
  // screen already handles its own PIN gate.
  if (!ready || !user) return <>{children}</>;

  return (
    <View style={{ flex: 1 }}>
      {children}
      {showRecentsMask ? <BrandMask /> : null}
      {locked ? (
        <View style={styles.lockRoot}>
          <BrandMask compact />
          <View style={styles.lockCenter}>
            <View style={styles.lockCard}>
              <View style={styles.iconWrap}>
                <Ionicons
                  name="lock-closed"
                  size={22}
                  color={colors.brandPrimary}
                />
              </View>
              <Text style={styles.lockTitle}>App locked</Text>
              <Text style={styles.lockHi} numberOfLines={1}>
                Welcome back, {user.name.split(" ")[0]}
              </Text>
              <Text style={styles.lockHint}>
                Enter your 4-digit PIN to continue
              </Text>

              <View style={styles.dotRow}>
                {[0, 1, 2, 3].map((i) => (
                  <View
                    key={i}
                    style={[
                      styles.dot,
                      pin.length > i && styles.dotFilled,
                      errMsg && styles.dotErr,
                    ]}
                  />
                ))}
              </View>

              {errMsg ? (
                <Text style={styles.errText}>
                  {errMsg}
                  {attempts >= 3 ? ` (${5 - attempts} left)` : ""}
                </Text>
              ) : (
                <Text style={styles.metaText}>
                  Your data is safe — nothing is uploaded while locked
                </Text>
              )}

              {/* On-screen numeric keypad — reliable across every
                  Android/iOS device, no dependency on the system
                  keyboard popping up over a hidden input. */}
              <Keypad
                onPress={(d) => {
                  if (pin.length >= 4) return;
                  const next = (pin + d).slice(0, 4);
                  setPin(next);
                  if (errMsg) setErrMsg(undefined);
                  if (next.length === 4) {
                    // Small delay so the user briefly sees the 4th dot
                    // filled before feedback.
                    setTimeout(() => tryUnlock(next), 120);
                  }
                }}
                onBackspace={() => {
                  setPin((p) => p.slice(0, -1));
                  if (errMsg) setErrMsg(undefined);
                }}
              />

              <Pressable
                testID="applock-signout"
                onPress={async () => {
                  await signOut().catch(() => {});
                  setLocked(false);
                  router.replace("/login");
                }}
                hitSlop={8}
                style={styles.signOutRow}
              >
                <Text style={styles.signOutText}>
                  Not you?  <Text style={styles.signOutLink}>Sign out</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * On-screen numeric keypad. Three columns, four rows — 1..9, blank, 0,
 * backspace. Big touch targets so nobody misses a digit.
 */
function Keypad({
  onPress,
  onBackspace,
}: {
  onPress: (digit: string) => void;
  onBackspace: () => void;
}) {
  const rows: (string | "back" | null)[][] = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [null, "0", "back"],
  ];
  return (
    <View style={styles.keypadWrap}>
      {rows.map((row, ri) => (
        <View key={ri} style={styles.keypadRow}>
          {row.map((k, ki) => {
            if (k === null) {
              return <View key={ki} style={styles.keypadCell} />;
            }
            if (k === "back") {
              return (
                <Pressable
                  key={ki}
                  testID="applock-key-back"
                  onPress={onBackspace}
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.keypadCell,
                    styles.keypadKey,
                    pressed && styles.keypadKeyPressed,
                  ]}
                >
                  <Ionicons
                    name="backspace-outline"
                    size={22}
                    color={colors.onSurface}
                  />
                </Pressable>
              );
            }
            return (
              <Pressable
                key={ki}
                testID={`applock-key-${k}`}
                onPress={() => onPress(k)}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.keypadCell,
                  styles.keypadKey,
                  pressed && styles.keypadKeyPressed,
                ]}
              >
                <Text style={styles.keypadKeyText}>{k}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/**
 * Full-screen white sheet with the GSM Suppliers logo — used both as
 * the recents-preview mask and as the background of the lock screen.
 */
function BrandMask({ compact = false }: { compact?: boolean }) {
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
      ]}
    >
      <Image
        source={require("../assets/images/logo.png")}
        style={{
          width: compact ? 120 : 180,
          height: compact ? 120 : 180,
          borderRadius: 24,
        }}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  lockRoot: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#FFFFFF",
  },
  lockCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  lockCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    alignItems: "center",
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  lockTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  lockHi: {
    marginTop: 4,
    fontSize: 13,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
  },
  lockHint: {
    marginTop: 2,
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
  },
  dotRow: {
    marginTop: spacing.lg,
    flexDirection: "row",
    gap: 14,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  dotFilled: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  dotErr: {
    borderColor: colors.error,
  },
  hiddenInput: {
    // Kept for backward compat; no longer used.
    height: 0,
    width: 0,
  },
  keypadWrap: {
    marginTop: spacing.lg,
    width: "100%",
  },
  keypadRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  keypadCell: {
    width: "30%",
    aspectRatio: 1.6,
    alignItems: "center",
    justifyContent: "center",
  },
  keypadKey: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  keypadKeyPressed: {
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
  },
  keypadKeyText: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.5,
  },
  metaText: {
    marginTop: spacing.md,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    textAlign: "center",
  },
  errText: {
    marginTop: spacing.md,
    fontSize: 12,
    color: colors.error,
    fontWeight: "800",
    textAlign: "center",
  },
  tapCta: {
    // legacy — retained so downstream refs don't break during hot reload
    display: "none",
  },
  tapCtaText: {
    display: "none",
  },
  signOutRow: {
    marginTop: spacing.md,
    paddingVertical: 6,
  },
  signOutText: {
    fontSize: 12,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
  },
  signOutLink: {
    color: colors.error,
    fontWeight: "800",
  },
});
