import { Stack, useRouter, useSegments } from "expo-router";
import { Image, LogBox, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { useFonts } from "expo-font";
import { colors } from "../src/theme";
import { seedIfEmpty, signOut } from "../src/store";
import { setOnAccountDisabled } from "../src/api";
import { setSyncOnDisabled } from "../src/sync";
import { ToastProvider, useToast } from "../src/Toast";
import { AuthProvider, useAuth } from "../src/auth";
import { AppLockGate } from "../src/AppLock";
import { RecoveryGate } from "../src/RecoveryGate";

LogBox.ignoreAllLogs(true);

// Keep the native splash visible until auth state is ready, then reveal
// the first screen. Without this the splash flashes for a fraction of a
// second and users see a blank gray view while the auth cache loads.
SplashScreen.preventAutoHideAsync().catch(() => {});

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
    return () => {
      setOnAccountDisabled(null);
      setSyncOnDisabled(null);
    };
  }, [router, toast, refresh]);

  useEffect(() => {
    if (ready) {
      // Hide the native splash as soon as the auth cache is loaded so
      // the first real screen (Login / Onboarding / Tabs) becomes visible.
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const first = segments[0] as string | undefined;
    const isAuthScreen =
      first === "onboarding" ||
      first === "login" ||
      first === "forgot-pin" ||
      first === "register-admin";

    (async () => {
      if (!user) {
        // Fresh install (no local users) OR signed-out session → always
        // land on the Login page. Users can tap "Create Super Admin"
        // from Login to reach the onboarding flow if this really is a
        // first-time install.
        if (!isAuthScreen) {
          router.replace("/login");
        }
        return;
      }
      // Signed in
      if (user.role === "supervisor") {
        // Supervisors see Trips + Drivers tabs, plus a few permission-gated
        // side routes. Customers tab and per-customer ledger are hidden;
        // follow-ups are managed via the Notifications page directly.
        const second = segments[1] as string | undefined;
        if (isAuthScreen) {
          router.replace("/(tabs)/trips");
          return;
        }
        if (first === "(tabs)") {
          if (!second || (second !== "trips" && second !== "drivers")) {
            router.replace("/(tabs)/trips");
          }
          return;
        }
        const perms = user.permissions;
        // Base allow-list (always available inside the add-trip flow).
        // NOTE: Supervisors are NOT allowed on driver-performance
        // (revenue/profit aggregates), but keep /driver/[id] so they can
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
          "missing-bills": true,
          "purchase-bills": true,
          "add-purchase-bill": true,
          "supervisor-balance": true,
          "supervisor-advance-history": true,
          "supervisor-transaction-history": true,
          profile: true,
          "create-bill": perms?.canCreateBill !== false,
          bills: perms?.canCreateBill !== false,
          attendance: perms?.canMarkAttendance !== false,
        };
        if (first && allowedTop[first] === true) return;
        router.replace("/(tabs)/trips");
        return;
      }
      // Admin / Super Admin
      if (isAuthScreen) router.replace("/(tabs)");
    })();
  }, [ready, user, segments, router]);

  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }} />;
  }
  return <>{children}</>;
}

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
  });
  void _fontsLoaded;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <SafeAreaProvider>
        <ToastProvider>
          <AuthProvider>
            <StatusBar style="light" />
            <AuthGate>
              <AppLockGate>
              <RecoveryGate>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.surfaceSecondary },
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="onboarding" options={{ presentation: "card" }} />
                <Stack.Screen name="register-admin" options={{ presentation: "card" }} />
                <Stack.Screen name="login" options={{ presentation: "card" }} />
                <Stack.Screen name="users" options={{ presentation: "card" }} />
                <Stack.Screen name="add-trip" options={{ presentation: "card" }} />
                <Stack.Screen name="add-payment" options={{ presentation: "card" }} />
                <Stack.Screen name="add-customer" options={{ presentation: "card" }} />
                <Stack.Screen name="add-material" options={{ presentation: "card" }} />
                <Stack.Screen name="add-vehicle" options={{ presentation: "card" }} />
                <Stack.Screen name="add-loading-point" options={{ presentation: "card" }} />
                <Stack.Screen name="add-driver" options={{ presentation: "card" }} />
                <Stack.Screen name="add-expense" options={{ presentation: "card" }} />
                <Stack.Screen name="customer/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver-performance" options={{ presentation: "card" }} />
                <Stack.Screen name="attendance" options={{ presentation: "card" }} />
                <Stack.Screen name="attendance/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="forgot-pin" options={{ presentation: "card" }} />
                <Stack.Screen name="business-settings" options={{ presentation: "card" }} />
                <Stack.Screen name="gst-pending" options={{ presentation: "card" }} />
                <Stack.Screen name="missing-bills" options={{ presentation: "card" }} />
                <Stack.Screen name="purchase-bills" options={{ presentation: "card" }} />
                <Stack.Screen name="add-purchase-bill" options={{ presentation: "card" }} />
                <Stack.Screen name="quote" options={{ presentation: "card" }} />
                <Stack.Screen name="quotes-history" options={{ presentation: "card" }} />
                <Stack.Screen name="backup" options={{ presentation: "card" }} />
                <Stack.Screen name="manage" options={{ presentation: "card" }} />
                <Stack.Screen name="profile" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-advances" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-balance/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-advance-history/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="supervisor-transaction-history/[id]" options={{ presentation: "card" }} />
              </Stack>
              </RecoveryGate>
              </AppLockGate>
            </AuthGate>
          </AuthProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
