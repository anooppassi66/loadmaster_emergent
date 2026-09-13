import { Tabs } from "expo-router";
import { BottomTabBar } from "../../src/BottomTabBar";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <BottomTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="trips" options={{ title: "Trips" }} />
      <Tabs.Screen name="wallet" options={{ title: "Wallet" }} />
      <Tabs.Screen name="drivers" options={{ title: "Drivers" }} />
      <Tabs.Screen name="customers" options={{ title: "Customers" }} />
      <Tabs.Screen name="pnl" options={{ title: "P&L" }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
