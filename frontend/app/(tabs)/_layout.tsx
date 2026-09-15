import { Tabs } from "expo-router";
import { BottomTabBar } from "../../src/BottomTabBar";
import { usePoll } from "../../src/sync";

export default function TabsLayout() {
  // Background delta-sync across every tab so admins pick up new draft
  // trips created by supervisors (and vice versa) even when they aren't
  // on the Trips screen. The Trips screen itself polls faster (5s) via
  // its own usePoll — this global 15s tick just keeps the shared state
  // fresh and refreshes AppState on foreground.
  usePoll(15000);
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BottomTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="trips" options={{ title: "Trips" }} />
      <Tabs.Screen name="wallet" options={{ href: null }} />
      <Tabs.Screen name="drivers" options={{ title: "Drivers" }} />
      <Tabs.Screen name="customers" options={{ title: "Customers" }} />
      <Tabs.Screen name="pnl" options={{ title: "P&L" }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
