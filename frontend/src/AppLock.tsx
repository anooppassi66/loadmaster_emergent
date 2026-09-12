import React, { useEffect, useRef, useState } from "react";
import {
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
 * AppLockGate — lock behaviour on cold start only.
 *
 *   • The moment the app is launched (or after the OS has killed it and
 *     the user re-opens it), if there's a signed-in user we show the
 *     4-digit PIN prompt before revealing any data.
 *   • Once the correct PIN is entered, the app stays unlocked for the
 *     rest of the session — moving to the background, opening the app
 *     switcher, or receiving a phone call does NOT re-lock.
 *   • Signing in from the Login screen is always considered fresh
 *     authentication, so we skip the PIN prompt immediately after.
 *   • Android FLAG_SECURE stays enabled while signed in so the app
 *     switcher preview is still blanked by the OS — that's a passive
 *     protection with zero UX cost.
 */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { user, ready, refresh } = useAuth();
  const router = useRouter();

  // Master gate — starts undecided; flipped exactly once on cold start.
  const [locked, setLocked] = useState(false);
  // Captures whether a session existed on disk when the app cold-started.
  // If it did → lock. If not → user is signing in fresh so no lock needed.
  // "__pending__" is the pre-decision sentinel.
  const bootUserRef = useRef<string | "__none__" | "__pending__">(
    "__pending__",
  );

  // PIN entry state.
  const [pin, setPin] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [errMsg, setErrMsg] = useState<string | undefined>(undefined);

  // Passive Android FLAG_SECURE — hides recents preview at the OS level
  // without adding a JS overlay. No-op on iOS / web.
  useEffect(() => {
    if (!user) return;
    ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    return () => {
      ScreenCapture.allowScreenCaptureAsync().catch(() => {});
    };
  }, [user]);

  // Decide once — the first tick where `ready` flips to true.
  useEffect(() => {
    if (!ready) return;
    if (bootUserRef.current !== "__pending__") return;
    if (user) {
      // App started with a stored session → this is a cold-open of an
      // already signed-in account, so ask for the PIN before revealing
      // anything.
      bootUserRef.current = user.id;
      setLocked(true);
    } else {
      // Cold start with nobody signed in — the Login screen itself is
      // the PIN gate. Any subsequent sign-in should NOT trigger the
      // lock screen because we didn't cold-boot into a session.
      bootUserRef.current = "__none__";
    }
  }, [ready, user]);

  // Reset PIN input when the lock screen appears.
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
    const nextTries = attempts + 1;
    setAttempts(nextTries);
    setPin("");
    setErrMsg("Wrong PIN — try again");
    if (nextTries >= 5) {
      (async () => {
        // Navigate first so the underlying tabs never flash. Then clear
        // the session and refresh the auth context so AuthGate sees
        // `user === null` and doesn't bounce us back to the dashboard.
        router.replace("/login");
        try {
          await signOut();
        } catch {
          /* noop */
        }
        await refresh();
        setLocked(false);
      })();
    }
  };

  if (!ready || !user) return <>{children}</>;
  if (!locked) return <>{children}</>;

  return (
    <View style={{ flex: 1 }}>
      {children}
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
            <Text style={styles.lockTitle}>Welcome back</Text>
            <Text style={styles.lockHi} numberOfLines={1}>
              {user.name}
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
            ) : null}

            <Keypad
              onPress={(d) => {
                if (pin.length >= 4) return;
                const next = (pin + d).slice(0, 4);
                setPin(next);
                if (errMsg) setErrMsg(undefined);
                if (next.length === 4) {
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
                // Navigate FIRST so the tabs underneath don't briefly
                // flash. Then clear the session and force the auth
                // context to re-read so AuthGate observes `user === null`
                // and never bounces us back to /(tabs).
                router.replace("/login");
                try {
                  await signOut();
                } catch {
                  /* noop */
                }
                await refresh();
                setLocked(false);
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
