import Ionicons from "@react-native-vector-icons/ionicons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "./theme";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

const ICONS: Record<string, { active: IconName; inactive: IconName }> = {
  index: { active: "home", inactive: "home-outline" },
  trips: { active: "car", inactive: "car-outline" },
  customers: { active: "people", inactive: "people-outline" },
  pnl: { active: "cash", inactive: "cash-outline" },
};

const LABELS: Record<string, string> = {
  index: "Home",
  trips: "Trips",
  customers: "Customers",
  pnl: "P&L",
};

export function BottomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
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
                  <Ionicons
                    name={focused ? iconCfg.active : iconCfg.inactive}
                    size={22}
                    color={focused ? colors.brandPrimary : colors.muted}
                  />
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
