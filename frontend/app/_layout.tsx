import { Stack, useRouter, useSegments } from "expo-router";
import { AppState, Image, LogBox, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { useFonts } from "expo-font";
import { colors } from "../src/theme";
import { getCurrentUser, isFirstLaunch, seedIfEmpty, signOut } from "../src/store";
import { setOnAccountDisabled, setOnSubscriptionExpired, setOnUnauthorized } from "../src/api";
import { appAlert } from "../src/ActionPopup";
import {
  localExpired,
  markBlocked,
  refreshSubscriptionStatus,
  useSubscriptionStatus,
} from "../src/subscriptionStatus";
import { setSyncOnDisabled, fullResync } from "../src/sync";
import { tryRestoreSession } from "../src/sessionRestore";
import { ToastProvider, useToast } from "../src/Toast";
import { GlobalLoadingOverlay } from "../src/GlobalLoadingOverlay";
import { OfflineBanner } from "../src/OfflineBanner";
import { ActionPopupHost } from "../src/ActionPopup";
import { OverlayOutlet } from "../src/OverlayPortal";
import { useAppLocked } from "../src/appLockState";
import { AuthProvider, hasAccess, useAuth } from "../src/auth";
import { FirstLanguagePrompt } from "../src/LanguageSheet";
import { BootLoader } from "../src/BootLoader";
import { AnimatedSplash } from "../src/AnimatedSplash";
import { AppLockGate } from "../src/AppLock";

LogBox.ignoreAllLogs(true);

// Keep the native splash visible until auth state is ready, then reveal
// the first screen. Without this the splash flashes for a fraction of a
// second and users see a blank gray view while the auth cache loads.
SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * Robust splash-screen dismisser.
 *
 * WHY THIS EXISTS
 * ---------------
 * On Android 12+ the native splash uses the platform SplashScreen API,
 * which draws an animated icon inside a circular canvas at the centre
 * of the window. If `hideAsync()` is called BEFORE the RN view tree has
 * painted its first frame, the exit animation can be interrupted on some
 * devices (MIUI, ColorOS, One UI 4+) and leave the icon "stranded" over
 * the app content — the exact "GSM logo pill above the tab bar" bug
 * users have been reporting on installed APKs.
 *
 * The fix is a belt-and-braces approach:
 *   1. Wait for the ROOT view's first `onLayout` (guaranteed first paint).
 *   2. AND wait for `ready === true` from the auth cache.
 *   3. Retry `hideAsync()` a few times with a small delay because the
 *      call is a no-op if the native module isn't yet initialised.
 *   4. Have an absolute 3-second fallback that force-hides regardless.
 *   5. Also fire on every AppState "active" transition just in case a
 *      cold-start bug leaves a residual splash on the second launch.
 */
let _splashHiddenOnce = false;
// Glyph-font readiness (client report, Oct 2026): until the Ionicons /
// MaterialDesignIcons fonts finish loading, every icon paints as a ☒
// box (Quick Actions, bottom tab bar, everywhere). The splash must
// NEVER come down before the glyph fonts are ready, so those boxes are
// never visible — the first revealed frame already has real icons.
let _fontsReady = false;
async function _tryHideSplash(): Promise<boolean> {
  try {
    await SplashScreen.hideAsync();
    _splashHiddenOnce = true;
    return true;
  } catch {
    return false;
  }
}
function scheduleSplashHide(): void {
  // Never reveal the app before the icon glyph fonts are ready —
  // otherwise the first visible frame shows ☒ placeholder boxes.
  if (!_fontsReady) return;
  // Retry a few times — the very first attempt may race with the native
  // module's own initialisation, especially on cold-start.
  const attempt = (n: number) => {
    if (_splashHiddenOnce) return;
    _tryHideSplash().then((ok) => {
      if (!ok && n < 5) setTimeout(() => attempt(n + 1), 300);
    });
  };
  attempt(0);
}
// Absolute fallback: no matter what happens with the auth cache, the
// native splash MUST come down within 3 seconds of module load. Prevents
// the app from getting stuck behind the splash icon on flaky devices.
setTimeout(() => {
  if (!_splashHiddenOnce) {
    // Pathological font failure is still better than a stuck splash.
    _fontsReady = true;
    scheduleSplashHide();
  }
}, 3000);

// Prewarm icon assets - keep as-is
const iconAssets = [
  require("../assets/images/icon.png"),
  require("../assets/images/adaptive-icon.png"),
];
if (Platform.OS !== "web") {
  iconAssets.forEach((a) => {
    try {
      Image.prefetch(Image.resolveAssetSource(a).uri);
    } catch {}
  });
}

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, ready, refresh } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const toast = useToast();

  // Wire the "account disabled" hook once. When the backend rejects
  // a request with 403 because the current admin (or their parent
  // admin) has been disabled, we sign the user out and bounce them
  // to Login with a clear toast.
  useEffect(() => {
    const handleDisabled = () => {
      (async () => {
        toast.show("Account Disabled. Please contact Super Admin.", "error");
        try {
          await signOut();
        } catch {
          /* noop */
        }
        await refresh();
        router.replace("/login");
      })();
    };
    setOnAccountDisabled(handleDisabled);
    setSyncOnDisabled(handleDisabled);
    let asked = false;
    setOnUnauthorized(() => {
      if (asked) return;
      asked = true;
      (async () => {
        // Offline sign-in → try a silent session restore first; only ask
        // the user to sign in again when that isn't possible.
        if (await tryRestoreSession((await getCurrentUser())?.id)) {
          asked = false;
          fullResync().catch(() => {});
          return;
        }
        toast.show("Please sign in again to sync your data.", "info");
        try {
          await signOut();
        } catch {
          /* noop */
        }
        await refresh();
        router.replace("/login");
        asked = false;
      })();
    });
    return () => {
      setOnAccountDisabled(null);
      setSyncOnDisabled(null);
      setOnUnauthorized(null);
    };
  }, [router, toast, refresh]);

  useEffect(() => {
    if (ready) {
      // Hide the native splash as soon as the auth cache is loaded.
      // Uses the retry-safe scheduler so a device-specific race with
      // the exit animation never leaves the icon stranded on screen.
      scheduleSplashHide();
    }
  }, [ready]);

  // On some Android devices the OS-level splash icon can reappear when
  // the app comes back from background (rare but reproducible on MIUI).
  // Force another hide on every AppState → active transition just in
  // case, so users never see the GSM icon overlapping the tab bar.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") scheduleSplashHide();
    });
    return () => sub.remove();
  }, []);

  // Subscription gate: refresh status on sign-in, every 60s and when the
  // app returns to the foreground; a 402 from any API also re-checks.
  const sub = useSubscriptionStatus();
  useEffect(() => {
    if (!ready || !user) return;
    refreshSubscriptionStatus(user);
    const t = setInterval(() => {
      if (localExpired(user, sub.expiresAt)) markBlocked("SUBSCRIPTION_EXPIRED");
      refreshSubscriptionStatus(user);
    }, 60000);
    const s = AppState.addEventListener("change", (st) => {
      if (st === "active") refreshSubscriptionStatus(user);
    });
    setOnSubscriptionExpired((code) => markBlocked(code as any));
    return () => {
      clearInterval(t);
      s.remove();
      setOnSubscriptionExpired(null);
    };
  }, [ready, user, sub.expiresAt]);
  const warnedRef = useRef(false);

  useEffect(() => {
    if (!ready) return;
    const first = segments[0] as string | undefined;
    const isAuthScreen =
      first === "onboarding" ||
      first === "welcome" ||
      first === "login" ||
      first === "forgot-pin" ||
      first === "register-admin" ||
      first === "register-subscription";

    (async () => {
      if (!user) {
        // First launch on this install → Welcome (language + Login or
        // Start a New Business). Devices that have signed in before → Login.
        if (!isAuthScreen) {
          router.replace((await isFirstLaunch()) ? "/welcome" : "/login");
        }
        return;
      }
      // Plan ended → only the Subscribe page is reachable (backend also
      // blocks business APIs). One heads-up popup if they were mid-use.
      if (sub.blocked && user.role !== "super_admin") {
        if (first !== "subscribe") {
          if (!warnedRef.current && !isAuthScreen) {
            warnedRef.current = true;
            appAlert(
              "Plan ended",
              sub.blocked === "TENANT_SUBSCRIPTION_EXPIRED"
                ? "Your business subscription has ended. Please ask your Admin to renew."
                : "Your subscription has ended. Choose a plan to continue using LoadMaster.",
            );
          }
          router.replace("/subscribe");
        }
        return;
      }
      warnedRef.current = false;
      // Signed in
      if (user.role === "driver") {
        // Drivers have a single dashboard screen plus the Add Trip
        // loading step (they complete their assigned loads there) and
        // their profile. Everything else bounces back to the dashboard
        // so deep links or stale nav state can't leak admin data.
        if (
          first !== "driver-dashboard" &&
          first !== "profile" &&
          first !== "add-trip" &&
          // MY WALLET card opens the shared supervisor-balance ledger
          // page with ?type=driver — same design & actions the admin
          // sees for this driver.
          first !== "supervisor-balance"
        ) {
          router.replace("/driver-dashboard");
        }
        return;
      }
      // Business details are no longer a forced gate after sign-up: the
      // Home "Get Started" card links to Business Setup (Nov 2026).
      if (user.role === "supervisor") {
        // Supervisors see Home + Trips + Drivers tabs, plus a few
        // permission-gated side routes. Customers tab and per-customer
        // ledger are hidden; follow-ups are managed via the
        // Notifications page directly.
        const second = segments[1] as string | undefined;
        if (isAuthScreen) {
          router.replace("/(tabs)");
          return;
        }
        if (first === "(tabs)") {
          if (
            second &&
            second !== "index" &&
            second !== "trips" &&
            // Drivers tab only when the admin granted Drivers access.
            !(second === "drivers" && hasAccess(user, "canAccessDrivers"))
          ) {
            router.replace("/(tabs)");
          }
          return;
        }
        const perms = user.permissions;
        // Base allow-list (always available inside the add-trip flow).
        // NOTE: Supervisors never see driver revenue/profit aggregates
        // (hidden on the Drivers page), but keep /driver/[id] so they can
        // give advances and edit salaries. The driver detail hides the
        // performance stats internally when the viewer is a supervisor.
        // Customer ledger is blocked; only /notifications is allowed for
        // follow-up management.
        const allowedTop: Record<string, boolean> = {
          "add-trip": true,
          "add-customer": perms?.canAddCustomer !== false,
          "add-vehicle": perms?.canAddVehicle !== false,
          "add-loading-point": true,
          "add-driver": perms?.canAddDriver === true,
          "add-material": perms?.canAccessMaterials !== false,
          "add-expense": perms?.canAddExpense !== false,
          driver: true,
          notifications: true,
          "gst-pending": true,
          "purchase-bills": true,
          "add-purchase-bill": true,
          "supervisor-balance": true,
          "supervisor-advance-history": true,
          "supervisor-transaction-history": true,
          "trip-overview": true,
          "vehicle-roi": true,
          "driver-allowances": true,
          "create-new-trip": true,
          profile: true,
          "create-bill": perms?.canCreateBill !== false,
          bills: perms?.canCreateBill !== false,
          attendance: perms?.canMarkAttendance !== false,
          // Notes → Sites (supervisors may view/add sites).
          sites: true,
          "site-form": true,
        };
        if (first && allowedTop[first] === true) return;
        router.replace("/(tabs)");
        return;
      }
      // Admin: Business-Type-disabled modules can't be opened by link.
      if (user.role === "admin") {
        const p = user.permissions || {};
        const noVeh = p.canAccessVehicles === false;
        const noDrv = p.canAccessDrivers === false;
        const blocked: Record<string, boolean> = {
          "add-vehicle": noVeh,
          vehicles: noVeh,
          "vehicle-roi": noVeh,
          "add-driver": noDrv,
          drivers: noDrv,
          driver: noDrv,
          attendance: noDrv,
          "driver-allowances": noDrv,
          "create-bill": p.canCreateBill === false,
          bills: p.canCreateBill === false,
        };
        if (first && blocked[first]) {
          router.replace("/(tabs)");
          return;
        }
      }
      // Admin / Super Admin
      if (isAuthScreen) router.replace("/(tabs)");
    })();
  }, [ready, user, segments, router, sub.blocked]);

  if (!ready) return <BootLoader />;
  return <>{children}</>;
}

/** Add/Create forms slide up from the bottom; the same form opened to
 *  EDIT (editId) pushes from the right like any inner page. */
const createFormOptions = ({ route }: { route: { params?: object } }) => {
  const editing = !!(route.params as any)?.editId;
  return {
    presentation: "card" as const,
    animation: (editing ? "slide_from_right" : "slide_from_bottom") as
      | "slide_from_right"
      | "slide_from_bottom",
    // Swipe-to-close follows the direction the form came in from.
    gestureDirection: (editing ? "horizontal" : "vertical") as "horizontal" | "vertical",
    animationDuration: 280,
  };
};

export default function RootLayout() {
  useEffect(() => {
    seedIfEmpty().catch(() => {});
  }, []);
  // Load SpaceMono (used on the Bill 2 form + wallet numbers) and
  // VT323 (used on Bill 1 for the authentic dot-matrix printer look).
  // Both are bundled so they swap in on the very next paint — the
  // load promise is intentionally discarded to avoid blocking the
  // initial render.
  const [_fontsLoaded] = useFonts({
    SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
    VT323: require("../assets/fonts/VT323-Regular.ttf"),
    // Inter — the single app-wide UI font family (all four weights).
    "Inter-Regular": require("../assets/fonts/Inter-Regular.ttf"),
    "Inter-Medium": require("../assets/fonts/Inter-Medium.ttf"),
    "Inter-SemiBold": require("../assets/fonts/Inter-SemiBold.ttf"),
    "Inter-Bold": require("../assets/fonts/Inter-Bold.ttf"),
    // Icon glyph fonts — loaded explicitly so they are ready before the
    // first revealed frame (fixes ☒ placeholder boxes on Quick Actions
    // and the bottom tab bar, especially on the web preview where no
    // native splash covers the gap).
    Ionicons: require("@react-native-vector-icons/ionicons/fonts/Ionicons.ttf"),
    MaterialDesignIcons: require("@react-native-vector-icons/material-design-icons/fonts/MaterialDesignIcons.ttf"),
  });

  // Flip the module flag and re-attempt the splash hide the moment the
  // fonts are ready (covers the case where first paint happened first).
  useEffect(() => {
    if (_fontsLoaded) {
      _fontsReady = true;
      scheduleSplashHide();
    }
  }, [_fontsLoaded]);

  // Web has no native splash covering the font gap — hold a plain
  // background until the glyph fonts are in so icons never flash ☒.
  // A 3s fallback matches the splash fallback above.
  const [fontFallback, setFontFallback] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setFontFallback(true), 3000);
    return () => clearTimeout(t);
  }, []);
  const glyphsReady = _fontsLoaded || fontFallback;
  const [showIntro, setShowIntro] = useState(true);
  const hideIntro = useCallback(() => setShowIntro(false), []);

  // Fire `hideAsync()` the moment the root view lays out for the first
  // time. This is the canonical Expo pattern that guarantees the RN
  // view tree has painted at least one frame BEFORE the OS starts the
  // splash exit animation — otherwise the animation can be interrupted
  // and the icon left painted on top of the app (the bug users see on
  // installed APKs).
  const firstLayoutRef = useRef(false);
  const onRootLayout = () => {
    if (firstLayoutRef.current) return;
    firstLayoutRef.current = true;
    scheduleSplashHide();
  };

  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}
      onLayout={onRootLayout}
    >
      <SafeAreaProvider>
        <KeyboardProvider>
        <ToastProvider>
          <AuthProvider>
            {/* Web has no native splash: hold a plain brand background
                until the icon glyph fonts are in, so Quick Actions and
                the tab bar never flash ☒ boxes (client report, Oct
                2026). Native is covered by the splash gate above. */}
            {glyphsReady || Platform.OS !== "web" ? (
            <>
            <StatusBar style="light" backgroundColor="transparent" translucent />
            <AuthGate>
              <AppLockGate>
              <OfflineBanner />
              <FirstLanguagePrompt />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.surfaceSecondary },
                  // Navigation standard: inner/detail pages push from the
                  // right on BOTH platforms; back reverses it.
                  animation: "slide_from_right",
                  animationDuration: 250,
                  gestureEnabled: true,
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: "fade", animationDuration: 200 }} />
                <Stack.Screen name="welcome" options={{ animation: "fade" }} />
                <Stack.Screen name="onboarding" options={{ presentation: "card" }} />
                <Stack.Screen name="register-admin" options={{ presentation: "card" }} />
                <Stack.Screen name="register-subscription" options={{ presentation: "card", gestureEnabled: false }} />
                <Stack.Screen name="login" options={{ presentation: "card" }} />
                <Stack.Screen name="users" options={{ presentation: "card" }} />
                <Stack.Screen name="add-trip" options={createFormOptions} />
                <Stack.Screen name="add-payment" options={createFormOptions} />
                <Stack.Screen name="add-customer" options={createFormOptions} />
                <Stack.Screen name="add-material" options={createFormOptions} />
                <Stack.Screen name="add-vehicle" options={createFormOptions} />
                <Stack.Screen name="add-loading-point" options={createFormOptions} />
                <Stack.Screen name="add-driver" options={createFormOptions} />
                <Stack.Screen name="add-expense" options={createFormOptions} />
                <Stack.Screen name="customer/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver-dashboard" options={{ presentation: "card" }} />
                <Stack.Screen name="attendance" options={{ presentation: "card" }} />
                <Stack.Screen name="attendance/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="forgot-pin" options={{ presentation: "card" }} />
                <Stack.Screen name="business-settings" options={{ presentation: "card" }} />
                <Stack.Screen name="gst-pending" options={{ presentation: "card" }} />
                <Stack.Screen name="purchase-bills" options={{ presentation: "card" }} />
                <Stack.Screen name="add-purchase-bill" options={createFormOptions} />
                <Stack.Screen name="quote" options={createFormOptions} />
                <Stack.Screen name="quotes-history" options={{ presentation: "card" }} />
                <Stack.Screen name="backup" options={{ presentation: "card" }} />
                <Stack.Screen name="manage" options={{ presentation: "card" }} />
                <Stack.Screen name="profile" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-advances" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-balance/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-advance-history/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-transaction-history/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="customer-report" options={{ presentation: "card" }} />
                <Stack.Screen name="trip-overview" options={{ presentation: "card" }} />
                <Stack.Screen name="vehicle-roi" options={{ presentation: "card" }} />
                <Stack.Screen name="driver-allowances" options={{ presentation: "card" }} />
                <Stack.Screen name="create-new-trip" options={createFormOptions} />
                <Stack.Screen name="subscribe" options={{ presentation: "card", gestureEnabled: false }} />
                <Stack.Screen name="business-setup" options={{ presentation: "card" }} />
              </Stack>
              </AppLockGate>
            </AuthGate>
            </>
            ) : (
              <BootLoader />
            )}
          </AuthProvider>
          <ActionPopupHost />
          {/* Base overlay layer — toasts / alerts land here when no
              Modal is open; otherwise in the top-most Modal's outlet. */}
          <LockAwareOutlet />
          <GlobalLoadingOverlay />
          {showIntro && glyphsReady && <AnimatedSplash onDone={hideIntro} />}
        </ToastProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Root toast/alert outlet — hidden while the PIN lock is showing so no
 *  popup or data is drawn above the lock screen. */
function LockAwareOutlet() {
  const locked = useAppLocked();
  return locked ? null : <OverlayOutlet />;
}
