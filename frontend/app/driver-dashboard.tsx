/**
 * Driver Dashboard — the ONE screen a signed-in driver ever sees.
 *
 * Purpose:
 *   - Show the driver's own profile (name, phone, driver type, salary/
 *     rent, duty shift) so they can confirm the details their admin
 *     has on file.
 *   - Show today's + this month's totals (trips, KM, quantity).
 *   - Mark today's attendance (Present / Absent / Leave) in one tap.
 *   - Scroll their assigned trips list (newest first, published or
 *     draft) so they can see what's been logged against their name.
 *
 * Access:
 *   - Reached automatically after login when `user.role === "driver"`.
 *   - The AuthGate in `_layout.tsx` forces any other route back here,
 *     so drivers can never accidentally reach admin/supervisor screens.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  getDriver,
  getMyAdminScope,
  getUserById,
  isPublishedTrip,
  listDriverAttendance,
  listMyUnreadNotifications,
  listTripsForDriver,
  markNotificationRead,
  setAttendance,
  signOut,
  type SystemNotification,
} from "../src/store";
import { apiGetBusinessSettings } from "../src/api";
import { fullResync, useSyncedLoader } from "../src/sync";
import { useAuth } from "../src/auth";
import type { Driver, Trip } from "../src/types";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";

/** Local YYYY-MM-DD (in device timezone) for today. Matches the format
 *  used by `setAttendance` — never call `toISOString().slice(0,10)`
 *  because that shifts by up to a day for users east of UTC. */
function todayKey(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** "Sat, 15 Jun" style label for card sub-headers. */
function friendlyDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

type AttStatus = "present" | "half" | "absent";

export default function DriverDashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, refresh } = useAuth();

  const [driver, setDriver] = useState<Driver | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [businessName, setBusinessName] = useState("");
  const [businessLogo, setBusinessLogo] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [notifs, setNotifs] = useState<SystemNotification[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<AttStatus | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAtt, setMarkingAtt] = useState<AttStatus | null>(null);

  const load = useCallback(async () => {
    if (!user || !user.driverId) {
      // Somehow a driver signed in without a linked Driver record —
      // sign them back out and let the login screen re-authenticate.
      // This is a safety net; the Add Driver form guarantees the link.
      await signOut();
      await refresh();
      router.replace("/login");
      return;
    }
    const [d, ts, att, unread] = await Promise.all([
      getDriver(user.driverId),
      listTripsForDriver(user.driverId),
      listDriverAttendance(user.driverId),
      listMyUnreadNotifications(),
    ]);
    setDriver(d);
    setTrips(ts);
    // "Trip assigned" pings the admin pushed to this driver's login.
    setNotifs(unread.filter((n) => n.kind === "trip_assigned"));
    const tk = todayKey();
    const todayRow = att.find((a) => a.date === tk);
    setTodayAttendance(
      todayRow ? (todayRow.status as AttStatus) : null,
    );
    // Company name for the header — online: the tenant's business
    // settings; offline: the admin's registered businessName from the
    // users cache. Falls back to a generic label so the header never
    // renders blank.
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      const fromSettings = (s.businessName || "").trim();
      if (fromSettings) {
        setBusinessName(fromSettings);
      } else if (user.createdBy) {
        const admin = await getUserById(user.createdBy);
        setBusinessName((admin?.businessName || "").trim());
      }
      // Company logo — same source the admin Home header uses. Falls
      // back to the bundled app icon when unset or when the URL fails
      // to load (handled by `logoFailed` in the render).
      setBusinessLogo(s.logo || null);
      setLogoFailed(false);
    } catch {
      // offline — try the users cache
      if (user.createdBy) {
        try {
          const admin = await getUserById(user.createdBy);
          setBusinessName((admin?.businessName || "").trim());
        } catch {
          /* keep blank — header hides it */
        }
      }
    }
    setLoading(false);
  }, [user, refresh, router]);

  useEffect(() => {
    load();
  }, [load]);
  // Re-run the loader whenever the sync bus fires (e.g. the admin just
  // assigned a trip on their device and this device's poll pulled it).
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Pull the latest data from the server so the driver sees trips
      // their admin just added on another device. Any failure (offline)
      // silently falls back to the local cache.
      await fullResync();
    } catch {
      /* offline — keep cached view */
    }
    await load();
    setRefreshing(false);
  }, [load]);

  const onLogout = async () => {
    try {
      await signOut();
    } catch {
      /* noop */
    }
    await refresh();
    router.replace("/login");
  };

  const onMarkAttendance = async (status: AttStatus) => {
    if (!user?.driverId) return;
    setMarkingAtt(status);
    try {
      await setAttendance(user.driverId, todayKey(), status, undefined, "manual");
      setTodayAttendance(status);
      toast.success(
        status === "present"
          ? "Marked Present for today"
          : status === "absent"
            ? "Marked Absent for today"
            : "Marked Half Day for today",
      );
    } catch (e: any) {
      toast.show(e?.message || "Could not save attendance", "error");
    } finally {
      setMarkingAtt(null);
    }
  };

  // ---------- Aggregations (today + this month) ----------
  const { todayTrips, monthTrips, monthKm, monthQty, totalEarnedPerDay } =
    useMemo(() => {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      const dayStart = new Date(y, m, now.getDate()).getTime();
      const dayEnd = dayStart + 86400000;
      const monthStart = new Date(y, m, 1).getTime();
      const monthEnd = new Date(y, m + 1, 1).getTime();
      let td = 0;
      let mt = 0;
      let mk = 0;
      let mq = 0;
      for (const t of trips) {
        if (!isPublishedTrip(t)) continue;
        const ts = new Date(t.date).getTime();
        if (isNaN(ts)) continue;
        if (ts >= dayStart && ts < dayEnd) td += 1;
        if (ts >= monthStart && ts < monthEnd) {
          mt += 1;
          if (typeof t.distanceKm === "number") mk += t.distanceKm;
          if (typeof t.quantity === "number") mq += t.quantity;
        }
      }
      // Per-day earnings preview for the driver — mirrors the same
      // math the admin sees on the Driver profile.
      let perDay = 0;
      if (driver) {
        if (driver.driverType === "rent") {
          perDay = driver.dailyRent || 0;
        } else if (
          driver.driverType === "salaried" &&
          typeof driver.monthlySalary === "number"
        ) {
          const divisor = driver.dutyType === "24h" ? 15 : 30;
          perDay = Math.round(driver.monthlySalary / divisor);
        }
      }
      return {
        todayTrips: td,
        monthTrips: mt,
        monthKm: Math.round(mk * 10) / 10,
        monthQty: Math.round(mq * 100) / 100,
        totalEarnedPerDay: perDay,
      };
    }, [trips, driver]);

  if (loading || !user) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={colors.brand} />
      </View>
    );
  }

  const displayName = driver?.name || user.name || "Driver";
  const initial = displayName.charAt(0).toUpperCase();
  const dtLabel =
    driver?.driverType === "rent" ? "RENT DRIVER" : "SALARIED";
  const dutyLabel =
    driver?.dutyType === "24h"
      ? "24 Hours Duty"
      : driver?.dutyType === "night"
        ? "Night Duty"
        : "Day Duty";
  const dutyIcon =
    driver?.dutyType === "24h" ? "🕛" : driver?.dutyType === "night" ? "🌙" : "☀️";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      {/* ------------- Header (brand + greeting + logout) ------------
          Mirrors the supervisor Home header: diagonal navy gradient,
          white-tile logo on the left, company name in bold white, the
          driver's name on the sub-line, and a pill Logout button. */}
      <LinearGradient
        colors={[colors.brand, colors.surfaceInverse]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + spacing.md }]}
      >
        <View style={styles.headerRow}>
          {/* Company logo from the admin's Business Settings (plain
              image — no edit affordance on the driver page). Falls
              back to the bundled app icon when no logo is set or the
              image fails to load. */}
          {businessLogo && !logoFailed ? (
            <Image
              source={{ uri: businessLogo }}
              style={styles.brandLogo}
              resizeMode="contain"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <Image
              source={require("../assets/images/icon.png")}
              style={styles.brandLogo}
              resizeMode="contain"
            />
          )}
          <View style={{ flex: 1 }}>
            {businessName ? (
              <Text style={styles.headerCompany} numberOfLines={1}>
                {businessName}
              </Text>
            ) : null}
            <Text style={styles.headerName} numberOfLines={1}>
              🚚 {displayName}
            </Text>
          </View>
          <Pressable
            testID="driver-logout"
            onPress={onLogout}
            style={({ pressed }) => [
              styles.logoutBtn,
              pressed && { opacity: 0.85 },
            ]}
            hitSlop={8}
          >
            <Ionicons name="log-out-outline" size={18} color="#FFFFFF" />
            <Text style={styles.logoutBtnText}>Logout</Text>
          </Pressable>
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing["2xl"],
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      >
        {/* ------------- Profile card ------------- */}
        <View style={styles.profileCard} testID="driver-profile-card">
          <View style={styles.profileTop}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initial}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.profileName} numberOfLines={1}>
                {displayName}
              </Text>
              <View style={styles.profileBadgeRow}>
                <View
                  style={[
                    styles.badge,
                    driver?.driverType === "rent"
                      ? { backgroundColor: "#FEF3C7" }
                      : { backgroundColor: colors.brandSecondary },
                  ]}
                >
                  <Text
                    style={[
                      styles.badgeText,
                      {
                        color:
                          driver?.driverType === "rent"
                            ? "#B45309"
                            : colors.onBrandSecondary,
                      },
                    ]}
                  >
                    {dtLabel}
                  </Text>
                </View>
                <View style={styles.dutyPill}>
                  <Text style={styles.dutyPillText}>
                    {dutyIcon} {dutyLabel}
                  </Text>
                </View>
              </View>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.profileMetaRow}>
            <View style={styles.profileMetaCell}>
              <Text style={styles.profileMetaLabel}>PHONE</Text>
              <Text style={styles.profileMetaValue} numberOfLines={1}>
                {driver?.phone || user.phone || "—"}
              </Text>
            </View>
            <View style={styles.profileMetaDivider} />
            <View style={styles.profileMetaCell}>
              <Text style={styles.profileMetaLabel}>
                {driver?.driverType === "rent" ? "DAILY RENT" : "MONTHLY SALARY"}
              </Text>
              <Text style={styles.profileMetaValue} numberOfLines={1}>
                {driver?.driverType === "rent"
                  ? typeof driver.dailyRent === "number"
                    ? formatCurrency(driver.dailyRent)
                    : "—"
                  : typeof driver?.monthlySalary === "number"
                    ? formatCurrency(driver.monthlySalary)
                    : "—"}
              </Text>
            </View>
            <View style={styles.profileMetaDivider} />
            <View style={styles.profileMetaCell}>
              <Text style={styles.profileMetaLabel}>PER PRESENT DAY</Text>
              <Text style={styles.profileMetaValue} numberOfLines={1}>
                {totalEarnedPerDay > 0
                  ? formatCurrency(totalEarnedPerDay)
                  : "—"}
              </Text>
            </View>
          </View>
        </View>

        {/* ------------- Trip-assigned notifications -------------
            Unread "trip_assigned" pings pushed by the admin. Tapping ✕
            marks them read (read state stays local to this device). */}
        {notifs.map((n) => (
          <View key={n.id} style={styles.notifCard} testID={`driver-notif-${n.id}`}>
            <View style={styles.notifIconWrap}>
              <Ionicons name="cube" size={16} color={colors.onBrandSecondary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.notifTitle}>{n.title}</Text>
              <Text style={styles.notifBody} numberOfLines={2}>
                {n.body}
              </Text>
            </View>
            <Pressable
              testID={`driver-notif-dismiss-${n.id}`}
              onPress={async () => {
                await markNotificationRead(n.id);
                setNotifs((prev) => prev.filter((x) => x.id !== n.id));
              }}
              hitSlop={8}
              style={styles.notifClose}
            >
              <Ionicons name="close" size={16} color={colors.muted} />
            </Pressable>
          </View>
        ))}

        {/* ------------- Today's Attendance ------------- */}
        <Text style={styles.sectionLabel}>TODAY&apos;S ATTENDANCE</Text>
        <View style={styles.attCard}>
          <Text style={styles.attHint}>
            Mark your attendance for today · {friendlyDate(new Date().toISOString())}
          </Text>
          <View style={styles.attRow}>
            {(
              [
                ["present", "Present", "#DCFCE7", "#166534"],
                ["half", "Half Day", "#FEF3C7", "#B45309"],
                ["absent", "Absent", "#FEE2E2", "#B91C1C"],
              ] as [AttStatus, string, string, string][]
            ).map(([key, label, bg, fg]) => {
              const active = todayAttendance === key;
              return (
                <Pressable
                  key={key}
                  testID={`driver-att-${key}`}
                  disabled={markingAtt !== null}
                  onPress={() => onMarkAttendance(key)}
                  style={({ pressed }) => [
                    styles.attChip,
                    active && {
                      backgroundColor: bg,
                      borderColor: fg,
                    },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text
                    style={[
                      styles.attChipText,
                      active && { color: fg },
                    ]}
                  >
                    {markingAtt === key ? "…" : label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* ------------- Stats (today + month) ------------- */}
        <Text style={styles.sectionLabel}>THIS MONTH</Text>
        <View style={styles.statsRow}>
          <View style={styles.statCard} testID="driver-stat-today">
            <Text style={styles.statLabel}>TODAY</Text>
            <Text style={styles.statValue}>{todayTrips}</Text>
            <Text style={styles.statSub}>
              {todayTrips === 1 ? "trip" : "trips"}
            </Text>
          </View>
          <View style={styles.statCard} testID="driver-stat-month">
            <Text style={styles.statLabel}>MONTH</Text>
            <Text style={styles.statValue}>{monthTrips}</Text>
            <Text style={styles.statSub}>
              {monthTrips === 1 ? "trip" : "trips"}
            </Text>
          </View>
          <View style={styles.statCard} testID="driver-stat-km">
            <Text style={styles.statLabel}>KM</Text>
            <Text style={styles.statValue}>{monthKm}</Text>
            <Text style={styles.statSub}>this month</Text>
          </View>
          <View style={styles.statCard} testID="driver-stat-qty">
            <Text style={styles.statLabel}>QTY</Text>
            <Text style={styles.statValue}>{monthQty}</Text>
            <Text style={styles.statSub}>tons</Text>
          </View>
        </View>

        {/* ------------- Assigned trips (newest first) ------------- */}
        <View style={styles.tripsHeader}>
          <Text style={styles.sectionLabel}>ASSIGNED LOADS</Text>
          <Text style={styles.tripsCount}>{trips.length}</Text>
        </View>
        {trips.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons
              name="car-outline"
              size={28}
              color={colors.muted}
            />
            <Text style={styles.emptyText}>
              No trips assigned yet. Pull to refresh once your admin adds
              a load.
            </Text>
          </View>
        ) : (
          trips.map((t) => (
            <View
              key={t.id}
              style={styles.tripCard}
              testID={`driver-trip-${t.id}`}
            >
              <View style={styles.tripHeaderRow}>
                <Text style={styles.tripDate}>{friendlyDate(t.date)}</Text>
                {t.dcNo ? (
                  <View style={styles.tripDcBadge}>
                    <Text style={styles.tripDcBadgeText}>DC {t.dcNo}</Text>
                  </View>
                ) : null}
                {!isPublishedTrip(t) ? (
                  <View style={styles.tripDraftBadge}>
                    <Text style={styles.tripDraftBadgeText}>DRAFT</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.tripRow}>
                <Ionicons
                  name="location-outline"
                  size={13}
                  color={colors.muted}
                />
                <Text style={styles.tripText} numberOfLines={2}>
                  {t.loadingPointName || "Loading point"}
                  {"  →  "}
                  {(t.deliveryAddress || "").split(",")[0] ||
                    t.siteLandmark ||
                    t.customerName ||
                    "Delivery"}
                </Text>
              </View>
              <View style={styles.tripChipRow}>
                {t.customerName ? (
                  <View style={styles.tripChip}>
                    <Ionicons name="person-outline" size={11} color={colors.brand} />
                    <Text style={styles.tripChipText} numberOfLines={1}>
                      {t.customerName}
                    </Text>
                  </View>
                ) : null}
                {t.materialName ? (
                  <View style={styles.tripChip}>
                    <Ionicons name="cube-outline" size={11} color={colors.brand} />
                    <Text style={styles.tripChipText} numberOfLines={1}>
                      {t.materialName}
                    </Text>
                  </View>
                ) : null}
                {typeof t.quantity === "number" && t.quantity > 0 ? (
                  <View style={styles.tripChip}>
                    <Text style={styles.tripChipMono}>
                      {t.quantity} T
                    </Text>
                  </View>
                ) : null}
                {typeof t.distanceKm === "number" && t.distanceKm > 0 ? (
                  <View style={styles.tripChip}>
                    <Text style={styles.tripChipMono}>
                      {t.distanceKm} km
                    </Text>
                  </View>
                ) : null}
                {t.vehicleName ? (
                  <View style={styles.tripChip}>
                    <Ionicons name="car-outline" size={11} color={colors.brand} />
                    <Text style={styles.tripChipText} numberOfLines={1}>
                      {t.vehicleName}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  brandLogo: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  headerCompany: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  headerName: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
    marginTop: 2,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  logoutBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  profileTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  profileName: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  profileBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    flexWrap: "wrap",
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  dutyPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dutyPillText: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: spacing.md,
  },
  profileMetaRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.xs,
  },
  profileMetaCell: {
    flex: 1,
    alignItems: "flex-start",
  },
  profileMetaLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    marginBottom: 3,
  },
  profileMetaValue: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  profileMetaDivider: {
    width: 1,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.xs,
  },
  attCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  attHint: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
    marginBottom: spacing.sm,
  },
  attRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  attChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
  },
  attChipText: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  statsRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  statLabel: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  statValue: {
    fontSize: 22,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
    marginTop: 4,
  },
  statSub: {
    fontSize: 9,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 2,
    textAlign: "center",
  },
  tripsHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  tripsCount: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
  },
  emptyText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 16,
  },
  notifCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  notifIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onBrandSecondary,
    letterSpacing: 0.2,
  },
  notifBody: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onBrandSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  notifClose: {
    padding: 4,
  },
  tripCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 6,
  },
  tripHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  tripDate: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.3,
  },
  tripDcBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: colors.brandSecondary,
  },
  tripDcBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.onBrandSecondary,
    letterSpacing: 0.5,
    fontFamily: monoFont,
  },
  tripDraftBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#FEF3C7",
  },
  tripDraftBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#B45309",
    letterSpacing: 0.5,
  },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tripText: {
    flex: 1,
    fontSize: 12,
    color: colors.onSurface,
    fontWeight: "700",
    lineHeight: 16,
  },
  tripChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tripChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    maxWidth: "100%",
  },
  tripChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurface,
    maxWidth: 140,
  },
  tripChipMono: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
});

// Suppress unused Platform import warning — kept for future device
// specific tweaks (haptic feedback on attendance mark).
void Platform;
