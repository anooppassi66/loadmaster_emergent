import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "./theme";
import { canAccessTab, hasAccess, useAuth } from "./auth";
import type { UserPermissions } from "./types";

type IonName = React.ComponentProps<typeof Ionicons>["name"];
type MdiName = React.ComponentProps<typeof MaterialCommunityIcons>["name"];
type IconEntry =
  | { set: "ion"; active: IonName; inactive: IonName }
  | { set: "mdi"; active: MdiName; inactive: MdiName };

const ICONS: Record<string, IconEntry> = {
  index: { set: "ion", active: "home", inactive: "home-outline" },
  trips: { set: "mdi", active: "truck", inactive: "truck-outline" },
  customers: { set: "ion", active: "people", inactive: "people-outline" },
  pnl: { set: "ion", active: "cash", inactive: "cash-outline" },
  drivers: { set: "mdi", active: "account-hard-hat", inactive: "account-hard-hat-outline" },
  wallet: { set: "ion", active: "wallet", inactive: "wallet-outline" },
};

const LABELS: Record<string, string> = {
  index: "Home",
  trips: "Trips",
  customers: "Customers",
  pnl: "P&L",
  drivers: "Drivers",
  wallet: "Wallet",
};

// Tab → the admin permission key that must be TRUE for that tab to be visible.
const TAB_PERMISSION: Record<string, keyof UserPermissions | undefined> = {
  customers: "canAccessCustomers",
  trips: "canAccessTrips",
  drivers: "canAccessDrivers",
  pnl: "canViewDashboardAnalytics",
  index: undefined, // Home is always available
  wallet: undefined, // Wallet is supervisor-only; role gate handles it
};

// Yellow used only for the raised center action; stays the same in light and
// dark themes so the badge always reads as a distinct create-action.
const CREATE_BILL_YELLOW = "#F5B301";

export function BottomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();

  const visibleRoutes = state.routes
    .filter((r) => ICONS[r.name])
    .filter((r) => canAccessTab(user?.role, r.name))
    .filter((r) => {
      const permKey = TAB_PERMISSION[r.name];
      return !permKey || hasAccess(user, permKey);
    });

  // "Create Bill" is a permissioned action. If the current user has
  // canCreateBill === false, we hide the raised FAB and rebalance the
  // remaining tabs to a normal 4-in-a-row layout. Undefined defaults
  // to true so legacy accounts don't accidentally lose it on upgrade.
  const canShowCreateBill = hasAccess(user, "canCreateBill" as any);

  // Split visible tabs around a centered slot for the raised "Create Bill"
  // action. `Math.ceil` keeps the extra tab on the left when odd, matching
  // the reference (Home, Trips | center | Customers, P&L).
  const half = Math.ceil(visibleRoutes.length / 2);
  const leftRoutes = visibleRoutes.slice(0, half);
  const rightRoutes = visibleRoutes.slice(half);

  const renderTab = (route: (typeof state.routes)[number]) => {
    const routeIndex = state.routes.findIndex((x) => x.key === route.key);
    const focused = state.index === routeIndex;
    const iconCfg = ICONS[route.name];
    const label = LABELS[route.name] || route.name;
    const onPress = () => {
      const event = navigation.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        navigation.navigate(route.name as never);
      }
    };
    return (
      <Pressable
        key={route.key}
        testID={`tab-${route.name}`}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={focused ? { selected: true } : {}}
        accessibilityLabel={label}
        style={styles.item}
      >
        <View
          style={[
            styles.pill,
            focused && {
              backgroundColor: colors.brandTertiary,
            },
          ]}
        >
          {iconCfg.set === "mdi" ? (
            <MaterialCommunityIcons
              name={focused ? iconCfg.active : iconCfg.inactive}
              size={22}
              color={focused ? colors.brandPrimary : colors.muted}
            />
          ) : (
            <Ionicons
              name={focused ? iconCfg.active : iconCfg.inactive}
              size={22}
              color={focused ? colors.brandPrimary : colors.muted}
            />
          )}
        </View>
        <Text
          style={[
            styles.label,
            {
              color: focused ? colors.brandPrimary : colors.muted,
            },
          ]}
        >
          {label}
        </Text>
        {focused ? <View style={styles.underline} /> : null}
      </Pressable>
    );
  };

  const onCreateBill = () => {
    router.push("/create-bill");
  };

  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: Math.max(insets.bottom, spacing.sm),
        },
      ]}
    >
      <View style={styles.inner}>
        {canShowCreateBill ? (
          <>
            {leftRoutes.map(renderTab)}
            {/* Reserved space so the raised button doesn't overlap other tabs */}
            <View style={styles.centerSlot} pointerEvents="none" />
            {rightRoutes.map(renderTab)}
          </>
        ) : (
          visibleRoutes.map(renderTab)
        )}
      </View>
      {canShowCreateBill ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.centerBtnWrap,
            { bottom: Math.max(insets.bottom, spacing.sm) + 14 },
          ]}
        >
          <Pressable
            testID="tab-create-bill"
            onPress={onCreateBill}
            accessibilityRole="button"
            accessibilityLabel="Create Bill"
            style={({ pressed }) => [pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <View style={styles.centerRing}>
              <MaterialCommunityIcons
                name="file-document-plus-outline"
                size={26}
                color={colors.brandPrimary}
              />
              <Text style={styles.centerLabel}>Create Bill</Text>
            </View>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  inner: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 4,
    gap: 2,
  },
  centerSlot: {
    // Reserves horizontal room in the tab row for the raised button so the
    // Trips/Customers labels don't get pushed off-center on wider phones.
    width: 78,
  },
  pill: {
    minWidth: 64,
    height: 36,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  label: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
    marginTop: 2,
  },
  underline: {
    marginTop: 2,
    width: 28,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.brandPrimary,
  },
  centerBtnWrap: {
    // Full-width overlay only used for centering — `pointerEvents="box-none"`
    // ensures it doesn't swallow taps meant for the tabs behind it. The child
    // Pressable is the only real touch target.
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  centerRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surface,
    borderWidth: 2.5,
    borderColor: CREATE_BILL_YELLOW,
    alignItems: "center",
    justifyContent: "center",
    // Slight lift so the ring visually sits above the bar
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  centerLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 2,
    letterSpacing: 0.2,
  },
});
