import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import * as ScreenCapture from "expo-screen-capture";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { useAuth } from "./auth";
import { signOut } from "./store";
import { verifyPinLocal } from "./pinHash";
import { authenticateBiometric, biometricLabel, isBiometricEnabled } from "./biometric";
import { useRouter } from "expo-router";
import { isAppLockEnabled, subscribeAppLockChange } from "./appLockSetting";
import { setAppLocked } from "./appLockState";

/**
 * ---- Trusted-native-transition suppression ---------------------------
 *
 * When the JS side deliberately opens a system UI that backgrounds the
 * app (native image picker, contact picker, share sheet, print dialog,
 * etc.) we don't want App Lock to slam the PIN keypad in the user's
 * face when they return. Callers wrap the operation in
 * `withAppLockSuppressed` (or manually pair `beginTrustedNativeAction`
 * / `endTrustedNativeAction`); the gate then treats the very next
 * `AppState → active` / `visibilitychange` event as trusted and does
 * NOT re-lock. This is only a temporary bypass — after the transition
 * completes, App Lock resumes locking on future background/foreground
 * cycles exactly like before.
 */
let SUPPRESS_RELOCK_UNTIL = 0;
/** Background time after which reopening the app asks for the PIN. */
export const RELOCK_AFTER_MS = 30_000;
// Cold-start escape hatch: while a trusted native picker (camera,
// gallery) is open, Android may KILL our process to free memory. The
// timestamp below is persisted to AsyncStorage so that if the app
// cold-starts back into that picker session, the App Lock gate skips
// the PIN instead of dumping the user on Login/PIN with their photo
// and form lost. 5-minute freshness window; cleared when the picker
// returns normally.
const TRUSTED_NATIVE_KEY = "gsm:trustedNativeAt";
export function beginTrustedNativeAction() {
  // Give the OS up to 60s to swap back — most pickers return well
  // under that. Long enough to cover slow permission prompts, short
  // enough that a rogue caller can't disable App Lock forever.
  SUPPRESS_RELOCK_UNTIL = Date.now() + 60_000;
  AsyncStorage.setItem(TRUSTED_NATIVE_KEY, String(Date.now())).catch(
    () => {},
  );
}
export function endTrustedNativeAction() {
  // Small grace window after the promise resolves so the
  // AppState/visibility event (which fires slightly after resolve on
  // Android/web) still counts as trusted.
  SUPPRESS_RELOCK_UNTIL = Date.now() + 2_000;
  AsyncStorage.removeItem(TRUSTED_NATIVE_KEY).catch(() => {});
}
export async function withAppLockSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  beginTrustedNativeAction();
  try {
    return await fn();
  } finally {
    endTrustedNativeAction();
  }
}
function isReLockSuppressed() {
  return Date.now() < SUPPRESS_RELOCK_UNTIL;
}

/**
 * Long-running native pickers (camera, gallery, document pickers) can
 * hold the user for MINUTES — framing a weigh-slip photo at a busy
 * weighbridge easily exceeds the 60s trusted window above, and the
 * app then re-locks to the PIN/Login screen on return, losing the
 * in-progress form. Suspend re-locking for the whole picker session
 * instead (same reference-counted mechanism the map picker uses);
 * `resumeAppLockRelock` leaves a 2s grace tail so the return event
 * itself is trusted.
 */
export async function withNativePickerSuspension<T>(
  fn: () => Promise<T>,
): Promise<T> {
  suspendAppLockRelock();
  try {
    return await fn();
  } finally {
    resumeAppLockRelock();
  }
}

/**
 * ---- Long-lived overlay suspension -------------------------------------
 *
 * `withAppLockSuppressed` covers SHORT native transitions (60s window).
 * The location map picker is different: the user can spend minutes
 * searching / panning, and on some Android builds simply opening or
 * closing the full-screen WebView modal emits spurious AppState
 * inactive→active cycles — with `leftAt === null` those fall straight
 * through the grace check and re-lock the app on Save. While the picker
 * is visible we therefore suspend re-locking entirely (reference-counted,
 * so overlapping overlays are safe). Genuine app switches re-lock again
 * the moment the picker closes.
 */
let SUSPEND_RELOCK_COUNT = 0;
export function suspendAppLockRelock() {
  SUSPEND_RELOCK_COUNT += 1;
  // Same persisted flag as beginTrustedNativeAction — a process death
  // DURING a suspended overlay (camera etc.) must cold-start unlocked.
  AsyncStorage.setItem(TRUSTED_NATIVE_KEY, String(Date.now())).catch(
    () => {},
  );
}
export function resumeAppLockRelock() {
  SUSPEND_RELOCK_COUNT = Math.max(0, SUSPEND_RELOCK_COUNT - 1);
  if (SUSPEND_RELOCK_COUNT === 0) {
    // Long grace tail: on some Android builds the `active` AppState
    // event is delivered 5–15 seconds AFTER the camera intent closes
    // (OS batches the activity resume with other work). A short 2s
    // tail let the gate re-lock in that window; 30s matches the gate's
    // own 30s grace-period and keeps parity with brief backgrounding.
    SUPPRESS_RELOCK_UNTIL = Date.now() + 30_000;
    // Picker returned normally — process survived, bypass not needed.
    AsyncStorage.removeItem(TRUSTED_NATIVE_KEY).catch(() => {});
  }
}

/**
 * AppLockGate — cold-start lock backed by an in-memory session flag.
 *
 *   • On JS module load, `sessionUnlocked` starts as `false`. Whenever
 *     the OS kills the app (or the user swipes it away), the module is
 *     re-evaluated on next launch, so the flag resets — exactly the
 *     behaviour we want for App Lock.
 *   • The Login screen flips `sessionUnlocked = true` after a
 *     successful sign-in; the PIN keypad here does the same after the
 *     correct PIN is entered. Signing out (or being kicked) clears it.
 *   • The gate simply renders the lock overlay whenever
 *     `ready && user && !sessionUnlocked` — no timing races, no
 *     one-shot booleans, no risk of "signed in but never asked for PIN"
 *     that we saw in production APKs.
 */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const {
    user,
    ready,
    refresh,
    sessionUnlocked,
    markSessionUnlocked,
    resetSessionUnlocked,
  } = useAuth();
  const router = useRouter();

  // Per-user "App Lock enabled" preference read from AsyncStorage.
  // `null` = still loading — treated as DISABLED (fail-open), matching
  // the default-OFF rule (Oct 2026): a fresh install must never flash
  // the PIN sheet while the preference is still being read. Read every
  // time the user changes so profile toggle updates immediately on
  // the next cold-start (and current session too, via effect below).
  const [lockEnabled, setLockEnabled] = useState<boolean | null>(null);
  // Have we checked the persisted trusted-native flag yet? Until this
  // flips true, we must NOT render the PIN overlay — otherwise a
  // cold-start triggered by Android killing the process mid-camera
  // flashes PIN for ~200ms before our async markSessionUnlocked() can
  // run. This gate is the real "camera returned to Login/PIN" fix.
  const [trustedChecked, setTrustedChecked] = useState(false);

  // Load the current setting whenever the signed-in user changes.
  useEffect(() => {
    if (!user) {
      setLockEnabled(null);
      // No user → never show PIN; treat trust as resolved.
      setTrustedChecked(true);
      return;
    }
    let cancelled = false;
    setTrustedChecked(false);
    (async () => {
      // Read enabled setting + trusted-native flag IN PARALLEL so the
      // gate can decide locked-vs-unlocked in a single state flip.
      const [enabled, ts] = await Promise.all([
        isAppLockEnabled(user.id),
        AsyncStorage.getItem(TRUSTED_NATIVE_KEY).catch(() => null),
      ]);
      if (cancelled) return;
      setLockEnabled(enabled);
      if (!enabled) {
        markSessionUnlocked();
      } else if (ts) {
        // Fresh (< 5 min) trusted flag → the process was killed while
        // a native picker was open. Unlock the session so we land
        // back INSIDE the app, not on the PIN screen.
        AsyncStorage.removeItem(TRUSTED_NATIVE_KEY).catch(() => {});
        if (Date.now() - Number(ts) < 5 * 60 * 1000) {
          markSessionUnlocked();
        }
      }
      // Allow the gate render path to proceed in the SAME tick as the
      // other state updates above, so there's no PIN flash.
      setTrustedChecked(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, markSessionUnlocked, user]);

  // Live subscription to Profile-side toggle changes. The moment the
  // user flips App Lock on/off in Profile we want the gate to
  // react instantly — no reload needed.
  //   - Turning ON: reset the unlocked flag so the PIN prompt appears
  //     on the next screen change.
  //   - Turning OFF: mark the session unlocked so the current view
  //     stays accessible.
  useEffect(() => {
    const unsub = subscribeAppLockChange((uid, enabled) => {
      if (!user || uid !== user.id) return;
      setLockEnabled(enabled);
      if (enabled) resetSessionUnlocked();
      else markSessionUnlocked();
    });
    return unsub;
  }, [user?.id, user, markSessionUnlocked, resetSessionUnlocked]);

  // Re-lock the session whenever the app returns to the foreground.
  //   - Native (AppState): fires on iOS/Android when the OS resumes
  //     the app from background/inactive. Guards against long-lived
  //     JS processes on Android that would otherwise keep the session
  //     unlocked for hours.
  //   - Web (visibilitychange): fires when the user switches back to
  //     the browser tab. Ensures Localhost/Web Preview also re-prompts
  //     for the PIN when the tab regains focus.
  // We only re-lock when App Lock is actually enabled AND the current
  // session has previously been unlocked — otherwise this would spam
  // the PIN prompt when the app first launches.
  const wasUnlockedRef = useRef(sessionUnlocked);
  // When the app left the foreground — a ref so it survives effect
  // re-runs (e.g. the user object refreshing while backgrounded).
  const leftAtRef = useRef<number | null>(null);
  useEffect(() => {
    wasUnlockedRef.current = sessionUnlocked;
  }, [sessionUnlocked]);

  useEffect(() => {
    if (!user || lockEnabled !== true) return;
    // Timed re-lock (client rule, Nov 2026): returning to the app within
    // RELOCK_AFTER_MS of leaving it does NOT ask for the PIN; staying
    // away for 30s or longer does. A full close (process killed) always
    // asks, because `sessionUnlocked` starts false on every cold start.
    // Short native UIs (share sheet, print, pickers) are additionally
    // covered by `withAppLockSuppressed` / `withNativePickerSuspension`.
    const relock = () => {
      const awayMs = leftAtRef.current === null ? 0 : Date.now() - leftAtRef.current;
      // An open long-lived overlay (map picker) suspends re-locking.
      if (SUSPEND_RELOCK_COUNT > 0) return;
      // Trusted-native-transition guard still wins (belt-and-braces).
      if (isReLockSuppressed()) return;
      // Back within the grace period → stay unlocked.
      if (awayMs < RELOCK_AFTER_MS) return;
      // Only re-lock if the user had explicitly unlocked this session.
      if (wasUnlockedRef.current) resetSessionUnlocked();
    };
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        relock();
        leftAtRef.current = null;
      } else if (state === "background" || state === "inactive") {
        // Record the first backgrounding timestamp; subsequent
        // transitions (inactive → background on iOS) don't reset it.
        if (leftAtRef.current === null) leftAtRef.current = Date.now();
      }
    });
    let removeVisibility: (() => void) | undefined;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const onVis = () => {
        if (document.visibilityState === "visible") {
          relock();
          leftAtRef.current = null;
        } else if (document.visibilityState === "hidden") {
          if (leftAtRef.current === null) leftAtRef.current = Date.now();
        }
      };
      document.addEventListener("visibilitychange", onVis);
      // Also re-lock on window focus for browsers that don't emit
      // visibilitychange reliably (e.g., some in-app webviews).
      const onFocus = () => {
        relock();
        leftAtRef.current = null;
      };
      const onBlur = () => {
        // Focus moving into an embedded frame (PDF preview) is not leaving the app.
        setTimeout(() => {
          if (document.activeElement?.tagName === "IFRAME") return;
          if (leftAtRef.current === null) leftAtRef.current = Date.now();
        }, 0);
      };
      window.addEventListener("focus", onFocus);
      window.addEventListener("blur", onBlur);
      removeVisibility = () => {
        document.removeEventListener("visibilitychange", onVis);
        window.removeEventListener("focus", onFocus);
        window.removeEventListener("blur", onBlur);
      };
    }
    return () => {
      sub.remove();
      if (removeVisibility) removeVisibility();
    };
  }, [user?.id, user, lockEnabled, resetSessionUnlocked]);

  // Whether the lock overlay should be shown right now. Shown ONLY
  // when the preference has finished loading and is explicitly true —
  // `null` (still reading) and `false` both render the app unlocked,
  // so the default-OFF rule never flashes the PIN sheet on launch.
  const locked =
    ready &&
    !!user &&
    lockEnabled === true &&
    !sessionUnlocked &&
    trustedChecked;

  // Broadcast so every Modal / popup outlet hides while locked.
  useEffect(() => {
    setAppLocked(!!locked);
  }, [locked]);

  // Smooth exit: the lock sheet fades out (150ms) instead of vanishing.
  const [lockFading, setLockFading] = useState(false);
  const lockOpacity = useRef(new Animated.Value(1)).current;
  const wasLockedRef = useRef(false);
  useEffect(() => {
    if (locked) {
      wasLockedRef.current = true;
      lockOpacity.stopAnimation();
      lockOpacity.setValue(1);
      setLockFading(false);
    } else if (wasLockedRef.current) {
      wasLockedRef.current = false;
      setLockFading(true);
      Animated.timing(lockOpacity, { toValue: 0, duration: 150, useNativeDriver: Platform.OS !== "web" }).start(() =>
        setLockFading(false),
      );
    }
  }, [locked, lockOpacity]);
  // Wrong PIN → short horizontal shake of the dots.
  const shakeX = useRef(new Animated.Value(0)).current;
  const shake = () => {
    const nd = Platform.OS !== "web";
    shakeX.setValue(0);
    Animated.sequence(
      [10, -10, 7, -7, 0].map((v) => Animated.timing(shakeX, { toValue: v, duration: 45, useNativeDriver: nd })),
    ).start();
  };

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

  // Reset PIN input when the lock screen appears.
  useEffect(() => {
    if (locked) {
      setPin("");
      setErrMsg(undefined);
    }
  }, [locked]);

  // Fingerprint / Face unlock (opt-in from Profile). Label is null when
  // the phone has no sensor, nothing enrolled, the user didn't opt in,
  // or on web — then only the PIN keypad shows.
  const [bioLabel, setBioLabel] = useState<string | null>(null);
  const bioAskedRef = useRef(false);
  const tryBiometric = useCallback(async () => {
    const ok = await withAppLockSuppressed(() => authenticateBiometric());
    if (ok) {
      markSessionUnlocked();
      setPin("");
      setAttempts(0);
      setErrMsg(undefined);
    }
  }, [markSessionUnlocked]);
  useEffect(() => {
    if (!locked || !user) {
      bioAskedRef.current = false;
      return;
    }
    let alive = true;
    (async () => {
      const on = await isBiometricEnabled(user.id);
      const label = on ? await biometricLabel() : null;
      if (!alive) return;
      setBioLabel(label);
      // Ask once automatically each time the lock screen appears.
      if (label && !bioAskedRef.current) {
        bioAskedRef.current = true;
        tryBiometric();
      }
    })();
    return () => {
      alive = false;
    };
  }, [locked, user, tryBiometric]);

  const tryUnlock = (candidate: string) => {
    if (!user) return;
    if (candidate.length !== 4) return;
    // Compare against the user's bcrypt hash (or legacy plaintext PIN
    // if the local cache hasn't caught up with the migration yet).
    if (verifyPinLocal(candidate, user)) {
      markSessionUnlocked();
      setPin("");
      setAttempts(0);
      setErrMsg(undefined);
      return;
    }
    const nextTries = attempts + 1;
    setAttempts(nextTries);
    setPin("");
    setErrMsg("Wrong PIN — try again");
    shake();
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
      })();
    }
  };

  // LAYOUT-INVARIANT RENDER (client bugfix, Oct 2026): previously the
  // gate returned a bare fragment when unlocked but a `flex:1` wrapper
  // View when locked. Mounting/unmounting that wrapper on every
  // lock → unlock cycle made Android recompute the window layout and
  // left a stray white strip at the bottom of the screen after the
  // user toggled App Lock ON and dismissed the PIN sheet. Every state
  // now renders the EXACT same wrapper, so toggling the lock can never
  // shift the underlying layout.
  return (
    <View style={{ flex: 1 }}>
      {/* Content under the lock: always the same flex:1 wrapper (layout-
          invariant), but hidden from screen readers / focus while locked. */}
      <View
        style={{ flex: 1 }}
        importantForAccessibility={locked ? "no-hide-descendants" : "auto"}
        accessibilityElementsHidden={!!locked}
        // Web: make everything underneath non-focusable while locked.
        {...(Platform.OS === "web" ? ({ inert: locked ? true : undefined } as any) : null)}
      >
        {children}
      </View>
      {ready && user && (locked || lockFading) ? (
        <Animated.View
          testID="applock-screen"
          style={[styles.lockRoot, { opacity: lockOpacity }]}
          pointerEvents={locked ? "auto" : "none"}
        >
        {/* Solid white sheet — no GSM logo behind the PIN card so the
            loading/lock screen reads as a clean minimal surface. */}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: "#FFFFFF" }]}
        />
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

            <Animated.View style={[styles.dotRow, { transform: [{ translateX: shakeX }] }]}>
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
            </Animated.View>

            {errMsg ? (
              <Text style={styles.errText} testID="applock-error">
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
                if (next.length === 4) tryUnlock(next);
              }}
              onBackspace={() => {
                setPin((p) => p.slice(0, -1));
                if (errMsg) setErrMsg(undefined);
              }}
            />

            {bioLabel ? (
              <Pressable
                testID="applock-biometric"
                onPress={tryBiometric}
                style={({ pressed }) => [styles.bioBtn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
              >
                <Ionicons
                  name={bioLabel === "Fingerprint" ? "finger-print-outline" : "scan-outline"}
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.bioBtnText}>Use {bioLabel}</Text>
              </Pressable>
            ) : null}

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
        </Animated.View>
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
 * Full-screen white sheet with the LoadMaster logo — used both as
 * the recents-preview mask and as the background of the lock screen.
 */
/**
 * BrandMask — deprecated. Previously drew the full-screen GSM
 * SUPPLIERS logo behind the App Lock PIN pad and the recents preview.
 * Removed per user request so the loading/lock screen has no logo.
 * Kept as a no-op stub to preserve import compatibility.
 */
function BrandMask({ compact = false }: { compact?: boolean }) {
  void compact;
  return null;
}
void BrandMask;

const styles = StyleSheet.create({
  bioBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 44,
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    alignSelf: "stretch",
  },
  bioBtnText: { fontSize: 14, fontWeight: "600", color: colors.brandPrimary },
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
    fontSize: 12,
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
