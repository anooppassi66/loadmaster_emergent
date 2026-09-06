import { Stack, useRouter, useSegments } from "expo-router";
import { Image, LogBox, Platform, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { colors } from "../src/theme";
import { hasAnyUser, seedIfEmpty } from "../src/store";
import { ToastProvider } from "../src/Toast";
import { AuthProvider, useAuth } from "../src/auth";

LogBox.ignoreAllLogs(true);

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
  const { user, ready } = useAuth();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (!ready) return;
    const first = segments[0] as string | undefined;
    const isAuthScreen = first === "onboarding" || first === "login";

    (async () => {
      if (!user) {
        const anyUser = await hasAnyUser();
        if (!anyUser) {
          if (first !== "onboarding") router.replace("/onboarding");
        } else if (!isAuthScreen) {
          router.replace("/login");
        }
        return;
      }
      // Signed in: kick out of auth screens
      if (isAuthScreen) router.replace("/(tabs)");
      // Supervisors: keep them in trips only
      if (user.role === "supervisor") {
        const allowed = new Set([
          "(tabs)",
          "add-trip",
          "trips",
          "add-customer",
          "add-vehicle",
        ]);
        if (first && !allowed.has(first)) {
          router.replace("/(tabs)/trips");
        }
      }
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

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <SafeAreaProvider>
        <ToastProvider>
          <AuthProvider>
            <StatusBar style="light" />
            <AuthGate>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.surfaceSecondary },
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="onboarding" options={{ presentation: "card" }} />
                <Stack.Screen name="login" options={{ presentation: "card" }} />
                <Stack.Screen name="users" options={{ presentation: "card" }} />
                <Stack.Screen name="add-trip" options={{ presentation: "card" }} />
                <Stack.Screen name="add-payment" options={{ presentation: "card" }} />
                <Stack.Screen name="add-customer" options={{ presentation: "card" }} />
                <Stack.Screen name="add-material" options={{ presentation: "card" }} />
                <Stack.Screen name="add-vehicle" options={{ presentation: "card" }} />
                <Stack.Screen name="add-driver" options={{ presentation: "card" }} />
                <Stack.Screen name="add-expense" options={{ presentation: "card" }} />
                <Stack.Screen name="customer/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver/[id]" options={{ presentation: "card" }} />
                <Stack.Screen name="driver-performance" options={{ presentation: "card" }} />
              </Stack>
            </AuthGate>
          </AuthProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
