import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing } from "./theme";
import { canAccessTab, hasAccess, useAuth } from "./auth";
import { useToast } from "./Toast";
import { listTrips } from "./store";
import { useSyncedLoader } from "./sync";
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

// Human-friendly reason strings shown in the toast when a supervisor
// taps a bottom-tab their admin hasn't unlocked yet.
const TAB_DISABLED_REASON: Record<string, string> = {
  trips: "Ask your admin to grant Trips access.",
  customers: "Ask your admin to grant Customers access.",
  drivers: "Ask your admin to grant Drivers access.",
  pnl: "Ask your admin to grant Dashboard Analytics access.",
};

// Yellow used only for the raised center action; stays the same in light and
// dark themes so the badge always reads as a distinct create-action.
const CREATE_BILL_YELLOW = "#F5B301";

// Expo Go's Android shell is NOT edge-to-edge: the app view already ends
// above the system navigation bar, yet react-native-safe-area-context
// still reports the bottom inset inside it — so adding insets.bottom as
// padding DOUBLE-pads the bar and shows the white strip the client
// reported (Expo Go only; the Emergent preview and standalone builds are
// edge-to-edge and need the real inset). Detect the shell once and skip
// the inset padding only there.
const IS_EXPO_GO = Constants.appOwnership === "expo";

export function BottomTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();

  // Trips-tab badge = exact count of DRAFT trips still in the
  // "DRAFT — needs sale details" state. Supervisors count only their
  // own drafts; admins / super admins count every draft in their
  // tenant scope (listTrips is already scope-filtered). Hidden at 0.
  // Reloads on mount and on every sync-bus fire, so the count updates
  // automatically when a draft is created, completed, edited, or
  // removed — on this device or any other.
  const [draftCount, setDraftCount] = useState(0);
  const loadDraftCount = useCallback(async () => {
    if (!user) {
      setDraftCount(0);
      return;
    }
    try {
      const trips = await listTrips();
      setDraftCount(
        user.role === "supervisor"
          ? trips.filter(
              (t) => t.status === "draft" && t.createdByUserId === user.id,
            ).length
          : trips.filter((t) => t.status === "draft").length,
      );
    } catch {
      /* keep last known count */
    }
  }, [user]);
  useEffect(() => {
    loadDraftCount();
  }, [loadDraftCount]);
  useSyncedLoader(loadDraftCount);

  // Show every tab the user's role is entitled to. Denied per-tab
  // permissions no longer HIDE the tab — instead we mark it disabled
  // so the layout stays stable and the user gets a clear reason when
  // they tap it. This matches the same pattern used on the Home
  // Quick Actions grid.
  const visibleRoutes = state.routes
    .filter((r) => ICONS[r.name])
    .filter((r) => canAccessTab(user?.role, r.name));

  const isTabDisabled = (routeName: string): boolean => {
    const permKey = TAB_PERMISSION[routeName];
    if (!permKey) return false;
    return !hasAccess(user, permKey);
  };

  // "Create Bill" is a permissioned action. When the current user has
  // canCreateBill === false, we keep the raised FAB VISIBLE but render
  // it in a disabled style — tapping it surfaces a toast instead of
  // opening the flow. Undefined defaults to true so legacy accounts
  // don't accidentally lose it on upgrade.
  const createBillEnabled = hasAccess(user, "canCreateBill" as any);
  // The FAB is always drawn for roles that have the "Create Bill"
  // capability in their entitlement space (admin/super_admin/supervisor).
  // We use `canAccessTab === true` for `index` as a proxy for "the user
  // is signed in as one of our roles" so the FAB never appears on the
  // login-less screens.
  const showCreateBillSlot = canAccessTab(user?.role, "index");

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
    const disabled = isTabDisabled(route.name);
    const onPress = () => {
      if (disabled) {
        toast.show(
          TAB_DISABLED_REASON[route.name] ||
            "Not allowed. Ask your admin to enable this.",
          "info",
        );
        return;
      }
      const event = navigation.emit({
        type: "tabPress",
        target: route.key,
        canPreventDefault: true,
      });
      if (!focused && !event.defaultPrevented) {
        navigation.navigate(route.name as never);
      }
    };
    // Colour scheme:
    //   focused (and enabled) → brand primary
    //   disabled              → soft grey (visually inert)
    //   otherwise             → muted (idle tab)
    const iconColor = disabled
      ? colors.borderStrong || "#CBD5E1"
      : focused
        ? colors.brandPrimary
        : colors.muted;
    const textColor = disabled
      ? colors.borderStrong || "#CBD5E1"
      : focused
        ? colors.brandPrimary
        : colors.muted;
    return (
      <Pressable
        key={route.key}
        testID={`tab-${route.name}`}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={
          disabled
            ? { disabled: true }
            : focused
              ? { selected: true }
              : {}
        }
        accessibilityLabel={label}
        style={styles.item}
      >
        <View
          style={[
            styles.pill,
            focused && !disabled
              ? { backgroundColor: colors.brandTertiary }
              : null,
          ]}
        >
          {iconCfg.set === "mdi" ? (
            <MaterialCommunityIcons
              name={focused && !disabled ? iconCfg.active : iconCfg.inactive}
              size={22}
              color={iconColor}
            />
          ) : (
            <Ionicons
              name={focused && !disabled ? iconCfg.active : iconCfg.inactive}
              size={22}
              color={iconColor}
            />
          )}
          {/* Draft-count badge on the Trips tab — exact number of
              "DRAFT — needs sale details" trips. Hidden at zero. */}
          {route.name === "trips" && draftCount > 0 ? (
            <View style={styles.tabBadge} testID="tab-trips-draft-badge">
              <Text style={styles.tabBadgeText}>
                {draftCount > 99 ? "99+" : draftCount}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.label, { color: textColor }]}>
          {label}
        </Text>
        {/* Active state = rounded pill background only. The small blue
            underline below the active item was removed per client
            request (Oct 2026). */}
      </Pressable>
    );
  };

  const onCreateBill = () => {
    if (!createBillEnabled) {
      toast.show(
        "Ask your admin to grant the Create Bill permission.",
        "info",
      );
      return;
    }
    router.push("/create-bill");
  };

  // Bottom padding below the tab row: real nav-bar inset on edge-to-edge
  // builds, a small constant inside Expo Go (shell already handles it).
  const bottomPad = IS_EXPO_GO
    ? spacing.sm
    : Math.max(insets.bottom, spacing.sm);

  return (
    <View
      style={{
        // WhatsApp/Instagram-style bottom bar (final permanent fix, Oct
        // 2026): the bar's own white background runs ALL THE WAY DOWN to
        // the screen's bottom edge, painting the zone behind the Android
        // 3-button / gesture nav. The system buttons simply overlay the
        // same white surface, so the eye reads ONE continuous bar with
        // no empty strip between the tabs and the system nav.
        backgroundColor: colors.surface,
        paddingBottom: bottomPad,
      }}
    >
      <View style={styles.bar}>
        <View style={styles.inner}>
          {showCreateBillSlot ? (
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
      </View>
      {showCreateBillSlot ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.centerBtnWrap,
            { bottom: bottomPad + 14 },
          ]}
        >
          <Pressable
            testID="tab-create-bill"
            onPress={onCreateBill}
            accessibilityRole="button"
            accessibilityLabel="Create Bill"
            accessibilityState={createBillEnabled ? {} : { disabled: true }}
            style={({ pressed }) => [
              pressed && createBillEnabled
                ? { transform: [{ scale: 0.96 }] }
                : null,
            ]}
          >
            <View
              style={[
                styles.centerRing,
                createBillEnabled
                  ? null
                  : { borderColor: "#CBD5E1", opacity: 0.55 },
              ]}
            >
              <MaterialCommunityIcons
                name="file-document-plus-outline"
                size={26}
                color={createBillEnabled ? colors.brandPrimary : "#94A3B8"}
              />
              <Text
                style={[
                  styles.centerLabel,
                  createBillEnabled ? null : { color: "#94A3B8" },
                ]}
              >
                Create Bill
              </Text>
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
    // WhatsApp-style flat bar (permanent fix, Oct 2026): NO rounded top
    // corners and NO shadow/elevation. The old rounded-card + elevation:8
    // combo cast a grey halo onto the nav-inset zone and let the page
    // background peek through the corner curves — exactly the "grey
    // shadow / extra area below the bar" the client reported. A flat,
    // hairline-topped bar over the same-white inset zone reads as one
    // continuous surface on every Android device.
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
    gap: 1,
  },
  centerSlot: {
    // Reserves horizontal room in the tab row for the raised button so the
    // Trips/Customers labels don't get pushed off-center on wider phones.
    width: 78,
  },
  pill: {
    minWidth: 64,
    height: 36,
    // 18 = height/2 — a true pill. Do NOT use radius.pill (999) here:
    // extreme radii render fine on web but fall back to a rectangle on
    // Android in Expo Go (client report, Oct 2026 — active-tab rounded
    // background missing on device, correct in preview).
    borderRadius: 18,
    // Android radius-loss bug (facebook/react-native#52415): when a
    // view's background toggles from TRANSPARENT to a colour, Android
    // drops the borderRadius. The active-tab pill toggles its bg on
    // focus, so it always keeps this base colour (same as the bar — looks
    // identical when inactive) and only swaps to brandTertiary when
    // active. Opaque→opaque keeps the corners rounded on Android.
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  tabBadge: {
    position: "absolute",
    top: -6,
    right: 8,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: colors.error,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  tabBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 12,
  },
  label: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
    marginTop: 1,
    // Android adds default font padding around text, which inflated the
    // icon→label gap vs the web preview (client report, Oct 2026).
    // includeFontPadding:false + tight lineHeight make the spacing
    // identical on Android, iOS and web for every tab.
    includeFontPadding: false,
    lineHeight: 13,
  } as any,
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
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 1,
    letterSpacing: 0.2,
    includeFontPadding: false,
    lineHeight: 13,
  } as any,
});
