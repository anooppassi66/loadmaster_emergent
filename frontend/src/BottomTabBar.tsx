import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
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
};

const LABELS: Record<string, string> = {
  index: "Home",
  trips: "Trips",
  customers: "Customers",
  pnl: "P&L",
  drivers: "Drivers",
};

// Tab → the admin permission key that must be TRUE for that tab to be visible.
const TAB_PERMISSION: Record<string, keyof UserPermissions | undefined> = {
  customers: "canAccessCustomers",
  trips: "canAccessTrips",
  drivers: "canAccessDrivers",
  pnl: "canViewDashboardAnalytics",
  index: undefined, // Home is always available
};

export function BottomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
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
        {state.routes
          .filter((r) => ICONS[r.name])
          .filter((r) => canAccessTab(user?.role, r.name))
          .filter((r) => {
            const permKey = TAB_PERMISSION[r.name];
            return !permKey || hasAccess(user, permKey);
          })
          .map((route) => {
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
          })}
      </View>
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
});
