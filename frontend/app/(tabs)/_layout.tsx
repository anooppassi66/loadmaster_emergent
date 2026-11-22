import { Tabs } from "expo-router";
import { BottomTabBar } from "../../src/BottomTabBar";
import { usePoll } from "../../src/sync";

export default function TabsLayout() {
  // GLOBAL multi-device sync: poll the backend every 5 seconds across
  // every tab so any action taken on another device (approval, wallet
  // top-up, new customer, payment, driver change, etc.) reaches this
  // device within seconds. When the poll picks up any change it fires
  // the sync event bus, and every mounted screen auto-refetches via
  // `useSyncedData()`.
  usePoll(5000);
  return (
    <Tabs
      screenOptions={{ headerShown: false, animation: "fade", transitionSpec: { animation: "timing", config: { duration: 150 } } }}
      tabBar={(props) => <BottomTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      {/* Tab order swap (client request, Oct 2026): Customers sits in
          the old Trips slot and vice-versa. Home / Create Bill / P&L
          positions are unchanged; icons and routes untouched. */}
      <Tabs.Screen name="customers" options={{ title: "Customers" }} />
      <Tabs.Screen name="trips" options={{ title: "Trips" }} />
      <Tabs.Screen name="drivers" options={{ title: "Drivers" }} />
      <Tabs.Screen name="pnl" options={{ title: "P&L" }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
