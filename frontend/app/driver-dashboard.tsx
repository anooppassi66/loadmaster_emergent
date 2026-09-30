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
  listBhattas,
  listDriverAttendance,
  listExpenses,
  listMyUnreadNotifications,
  listTripsForDriver,
  markNotificationRead,
  setAttendance,
  signOut,
  type SystemNotification,
} from "../src/store";
import { apiGetBusinessSettings } from "../src/api";
import { fullResync, usePoll, useSyncedLoader } from "../src/sync";
import { useAuth } from "../src/auth";
import type { Attendance, Driver, DriverBhatta, Expense, Trip } from "../src/types";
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

/** Local-timezone YYYY-MM-DD for a trip — mirrors the same helper on
 *  Trip Overview so cards and buckets agree at day boundaries. */
function tripDateISO(t: Trip): string {
  const raw = (t.date || "").trim();
  if (!raw) return todayKey();
  const d = new Date(raw);
  if (isNaN(d.getTime())) return todayKey();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Dynamic date label shown as a pill on every card: TODAY / TOMORROW /
 *  N DAYS MORE / YESTERDAY. Older past dates show nothing. */
function tripDateLabel(t: Trip): string | null {
  const d = new Date(`${tripDateISO(t)}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "TODAY";
  if (diff === 1) return "TOMORROW";
  if (diff === -1) return "YESTERDAY";
  if (diff > 1) return `${diff} DAYS MORE`;
  return null;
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
  // View-only finance snapshot (salary / bhatta / attendance month
  // summary) — mirrors the numbers on the admin's driver profile.
  const [attendanceList, setAttendanceList] = useState<Attendance[]>([]);
  const [driverExpenses, setDriverExpenses] = useState<Expense[]>([]);
  const [bhattas, setBhattas] = useState<DriverBhatta[]>([]);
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
    const [d, ts, att, unread, exps, bhs] = await Promise.all([
      getDriver(user.driverId),
      listTripsForDriver(user.driverId),
      listDriverAttendance(user.driverId),
      listMyUnreadNotifications(),
      listExpenses(),
      listBhattas(user.driverId),
    ]);
    setDriver(d);
    setTrips(ts);
    setAttendanceList(att);
    setDriverExpenses(exps.filter((e) => e.driverId === user.driverId));
    setBhattas(bhs);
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
  // Drivers never mount the (tabs) layout, which is where the global
  // sync poll normally lives — so the dashboard runs its own poll.
  // This is what makes a deleted / cancelled / newly assigned trip
  // appear or disappear here WITHOUT a manual refresh.
  usePoll(5000);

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

  // ---------- View-only salary / bhatta / attendance summary ----------
  // Same math as the admin's driver profile page (driver/[id].tsx) —
  // the driver SEES the numbers but cannot change anything here.
  const finance = useMemo(() => {
    const now = new Date();
    const mk = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    // Per-day rate — Day/Night ÷ days in month, 24h ÷ 15, rent = flat.
    let rate = 0;
    if (driver) {
      if (driver.driverType === "rent") rate = driver.dailyRent || 0;
      else if (typeof driver.monthlySalary === "number") {
        rate =
          driver.dutyType === "24h"
            ? driver.monthlySalary / 15
            : driver.monthlySalary / dim;
      }
    }
    let present = 0;
    let half = 0;
    let absent = 0;
    let payableDays = 0;
    for (const a of attendanceList) {
      if (!(a.date || "").startsWith(mk)) continue;
      if (a.status === "present") {
        present++;
        payableDays += 1;
      } else if (a.status === "half") {
        half++;
        payableDays += 0.5;
      } else if (a.status === "absent") absent++;
    }
    const earned = Math.round(payableDays * rate);
    const paid = driverExpenses
      .filter(
        (e) =>
          (e.category || "").toLowerCase() === "driver salary" &&
          (e.date || "").startsWith(mk),
      )
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const advance = driverExpenses
      .filter(
        (e) =>
          (e.category || "").toLowerCase() === "driver advance" &&
          (e.date || "").startsWith(mk),
      )
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const balance = Math.max(earned - paid - advance, 0);
    const bhattaPending = bhattas
      .filter((b) => b.status !== "paid")
      .reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const bhattaThisMonth = bhattas
      .filter((b) => (b.date || "").startsWith(mk))
      .reduce((s, b) => s + (Number(b.amount) || 0), 0);
    return {
      earned,
      paid,
      advance,
      balance,
      present,
      half,
      absent,
      payableDays,
      bhattaPending,
      bhattaThisMonth,
    };
  }, [driver, attendanceList, driverExpenses, bhattas]);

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

        {/* ------------- My Salary & Bhatta (view-only) -------------
            Mirrors the numbers on the admin's driver profile. The
            driver can only LOOK — marking/editing stays with admin. */}
        <Text style={styles.sectionLabel}>MY SALARY &amp; BHATTA — THIS MONTH</Text>
        <View style={styles.financeCard} testID="driver-finance-card">
          {/* Attendance row */}
          <View style={styles.financeRow}>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>PRESENT</Text>
              <Text style={[styles.financeValue, { color: colors.success }]}>
                {finance.present}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>HALF</Text>
              <Text style={[styles.financeValue, { color: "#B45309" }]}>
                {finance.half}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>ABSENT</Text>
              <Text style={[styles.financeValue, { color: colors.error }]}>
                {finance.absent}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>PAYABLE DAYS</Text>
              <Text style={styles.financeValue}>
                {finance.payableDays % 1 === 0
                  ? finance.payableDays
                  : finance.payableDays.toFixed(1)}
              </Text>
            </View>
          </View>
          <View style={styles.financeDivider} />
          {/* Salary row */}
          <View style={styles.financeRow}>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>EARNED</Text>
              <Text
                style={[styles.financeValue, { color: colors.success }]}
                testID="driver-finance-earned"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.earned)}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>ADVANCE</Text>
              <Text
                style={[styles.financeValue, { color: "#B45309" }]}
                testID="driver-finance-advance"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.advance)}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>PAID</Text>
              <Text
                style={styles.financeValue}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.paid)}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>BALANCE</Text>
              <Text
                style={[styles.financeValue, { color: colors.brandPrimary }]}
                testID="driver-finance-balance"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.balance)}
              </Text>
            </View>
          </View>
          <View style={styles.financeDivider} />
          {/* Bhatta row */}
          <View style={styles.financeRow}>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>BHATTA PENDING</Text>
              <Text
                style={[styles.financeValue, { color: "#B45309" }]}
                testID="driver-finance-bhatta-pending"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.bhattaPending)}
              </Text>
            </View>
            <View style={styles.financeCell}>
              <Text style={styles.financeLabel}>BHATTA THIS MONTH</Text>
              <Text
                style={styles.financeValue}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatCurrency(finance.bhattaThisMonth)}
              </Text>
            </View>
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
          trips.map((t) => {
            const st = (t.status || "new") as string;
            const dayLabel = tripDateLabel(t);
            const needsLoading = st === "new" || st === "loading";
            // A load whose trip date has already passed and still isn't
            // loaded is PENDING — surfaced with an orange pill so the
            // driver knows it's overdue.
            const isPending =
              needsLoading && tripDateISO(t) < todayKey();
            return (
              <View
                key={t.id}
                style={styles.tripCard}
                testID={`driver-trip-${t.id}`}
              >
                {/* Header: customer + date pill + DC badge + status — same
                    look as the Trip Overview New cards. */}
                <View style={styles.tripHeaderRow}>
                  <Text style={styles.tripCustomer} numberOfLines={1}>
                    {t.customerName || "-"}
                  </Text>
                  <View style={styles.tripBadgeRow}>
                    {dayLabel ? (
                      <View style={styles.tripDatePill}>
                        <Text style={styles.tripDatePillText}>{dayLabel}</Text>
                      </View>
                    ) : null}
                    {t.dcNo ? (
                      <View style={styles.tripDcPill}>
                        <Text style={styles.tripDcPillText}>
                          DC {t.dcNo}
                        </Text>
                      </View>
                    ) : null}
                    {!isPublishedTrip(t) ? (
                      <View
                        style={[
                          styles.tripStatusPill,
                          {
                            backgroundColor: isPending
                              ? "#F59E0B"
                              : st === "draft"
                                ? "#F59E0B"
                                : "#2563EB",
                          },
                        ]}
                      >
                        <Text style={styles.tripStatusPillText}>
                          {isPending
                            ? "PENDING"
                            : st === "draft"
                              ? "IN REVIEW"
                              : st === "loading"
                                ? "LOADING"
                                : "NEW"}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                <View style={styles.tripRow}>
                  <Ionicons name="cube-outline" size={14} color={colors.muted} />
                  <Text style={styles.tripText} numberOfLines={1}>
                    {t.materialName || "-"}
                  </Text>
                </View>
                <View style={styles.tripRow}>
                  <Ionicons name="location-outline" size={14} color={colors.muted} />
                  <Text style={styles.tripText} numberOfLines={2}>
                    {t.siteLocation ||
                      t.siteLandmark ||
                      (t.deliveryAddress || "").split(",")[0] ||
                      "—"}
                  </Text>
                </View>
                <View style={styles.tripRow}>
                  <Ionicons name="calendar-outline" size={14} color={colors.muted} />
                  <Text style={styles.tripText}>
                    Trip Date: {tripDateISO(t)}
                  </Text>
                </View>
                {/* Show WHO assigned the load only. The driver's own
                    name is never printed here (they already know who
                    they are) and legacy trips without an assigner
                    simply skip the row. */}
                {t.assignedByName ? (
                  <View style={styles.tripRow}>
                    <Ionicons
                      name="person-circle-outline"
                      size={14}
                      color={colors.brandPrimary}
                    />
                    <Text style={styles.tripDriverText}>
                      Assigned by: {t.assignedByName}
                    </Text>
                  </View>
                ) : null}
                {/* Loading button — the driver completes their assigned
                    load directly from here (opens the Add Trip loading
                    step with this trip pre-loaded). Draft/published
                    trips show no action — the admin takes over from
                    there. */}
                {needsLoading ? (
                  <View style={styles.tripActionRow}>
                    <Pressable
                      testID={`driver-trip-loading-${t.id}`}
                      onPress={() =>
                        router.push(`/add-trip?editId=${t.id}` as any)
                      }
                      style={({ pressed }) => [
                        styles.tripLoadingBtn,
                        pressed && { opacity: 0.9 },
                      ]}
                    >
                      <Ionicons
                        name={st === "loading" ? "sync-outline" : "arrow-forward"}
                        size={15}
                        color="#FFFFFF"
                      />
                      <Text style={styles.tripLoadingBtnText}>
                        {st === "loading" ? "Continue Loading" : "Loading"}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })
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
  financeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
  },
  financeRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingHorizontal: spacing.sm,
  },
  financeCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
  },
  financeLabel: {
    fontSize: 8,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    textAlign: "center",
  },
  financeValue: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
    marginTop: 3,
    textAlign: "center",
  },
  financeDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.sm,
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
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 6,
  },
  tripHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tripCustomer: {
    flex: 1,
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    paddingRight: 8,
  },
  tripBadgeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  tripDatePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#FEF3C7",
  },
  tripDatePillText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#B45309",
    letterSpacing: 0.6,
  },
  // DC number as a proper badge — sits next to the date pill in the
  // card header instead of inline text on the date row.
  tripDcPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.brandSecondary,
  },
  tripDcPillText: {
    fontSize: 10,
    fontWeight: "900",
    color: colors.onBrandSecondary,
    letterSpacing: 0.6,
    fontFamily: monoFont,
  },
  tripStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tripStatusPillText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tripText: {
    flex: 1,
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "600",
    lineHeight: 17,
  },
  tripDriverText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  tripActionRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginTop: 6,
  },
  tripLoadingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: "#2563EB",
  },
  tripLoadingBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
});

// Suppress unused Platform import warning — kept for future device
// specific tweaks (haptic feedback on attendance mark).
void Platform;
