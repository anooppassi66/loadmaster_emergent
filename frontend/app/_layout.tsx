import { Stack } from "expo-router";
import { LogBox, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { Image } from "react-native";
import { colors } from "../src/theme";
import { seedIfEmpty } from "../src/store";
import { ToastProvider } from "../src/Toast";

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

export default function RootLayout() {
  useEffect(() => {
    seedIfEmpty().catch(() => {});
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <SafeAreaProvider>
        <ToastProvider>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.surfaceSecondary },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="add-trip" options={{ presentation: "card" }} />
            <Stack.Screen name="add-payment" options={{ presentation: "card" }} />
            <Stack.Screen name="add-customer" options={{ presentation: "card" }} />
            <Stack.Screen name="add-material" options={{ presentation: "card" }} />
            <Stack.Screen name="add-vehicle" options={{ presentation: "card" }} />
            <Stack.Screen name="add-driver" options={{ presentation: "card" }} />
            <Stack.Screen name="add-expense" options={{ presentation: "card" }} />
            <Stack.Screen name="customer/[id]" options={{ presentation: "card" }} />
          </Stack>
        </ToastProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
