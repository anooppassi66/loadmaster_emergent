import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import {
  formatCurrency,
  listAttendance,
  listDrivers,
  listPublishedTrips,
} from "../../src/store";
import type { Attendance, Driver, Trip } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";
import { PrimaryFab, useFabCollapse } from "../../src/PrimaryFab";

function todayKey(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export default function DriversScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const fab = useFabCollapse();

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const [d, t, a] = await Promise.all([
      listDrivers(),
      listPublishedTrips(),
      listAttendance(),
    ]);
    // Newest driver at the top.
    setDrivers(
      d.sort((x, y) =>
        (x.createdAt || "") < (y.createdAt || "") ? 1 : -1,
      ),
    );
    setTrips(t);
    setAttendance(a);
    setFirstLoadDone(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Live multi-device sync: refetch whenever any device pushes a change
  // (new driver, attendance mark, published trip revenue update, etc.).
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const today = todayKey();
  const todayAttendance = useMemo(
    () => attendance.filter((a) => a.date === today),
    [attendance, today],
  );

  const present = todayAttendance.filter((a) => a.status === "present").length;
  const absent = todayAttendance.filter((a) => a.status === "absent").length;
  const leave = todayAttendance.filter((a) => a.status === "leave").length;

  const driverStats = useMemo(() => {
    return drivers.map((d) => {
      const drTrips = trips.filter((t) => t.driverId === d.id);
      const dcCount = drTrips.length;
      const revenue = drTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const todayStatus = todayAttendance.find((a) => a.driverId === d.id)?.status;
      return { driver: d, dcCount, revenue, todayStatus };
    });
  }, [drivers, trips, todayAttendance]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Drivers"
      />

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Today attendance summary */}
        <View style={styles.statsRow}>
          {(
            [
              ["Present", present, colors.success],
              ["Absent", absent, colors.error],
              ["Leave", leave, colors.warningStrong],
            ] as const
          ).map(([label, value, tint]) => (
            <View key={label} style={styles.statCard} testID={`drivers-stat-${label.toLowerCase()}`}>
              <Text style={[styles.statValue, { color: tint }]}>{value}</Text>
              <View style={styles.statLabelRow}>
                <View style={[styles.statDot, { backgroundColor: tint }]} />
                <Text style={styles.statLabel}>{label}</Text>
              </View>
            </View>
          ))}
        </View>
        {drivers.length > 0 && todayAttendance.length < drivers.length ? (
          <Text style={styles.notMarkedNote} testID="drivers-not-marked-note">
            {drivers.length - todayAttendance.length} not marked yet today
          </Text>
        ) : null}

        {/* Quick actions */}
        <View style={styles.actionsRow}>
          <ActionCard
            testID="drivers-mark-attendance"
            icon="calendar"
            label="Attendance"
            hint="Mark today's status"
            color={colors.brand}
            onPress={() => router.push("/attendance")}
          />
          {!isSupervisor ? (
            <ActionCard
              testID="drivers-performance"
              icon="trending-up"
              label="Performance"
              hint="Trips & revenue"
              color={colors.info}
              onPress={() => router.push("/driver-performance")}
            />
          ) : null}
        </View>

        {/* Driver list */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>All Drivers</Text>
        </View>

        {/* Skeleton while the first fetch runs — the empty card only
            appears after the load confirms there are no drivers. */}
        {!firstLoadDone && drivers.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : drivers.length === 0 ? (
          <View style={styles.empty}>
            <MaterialCommunityIcons
              name="account-hard-hat-outline"
              size={44}
              color={colors.muted}
            />
            <Text style={styles.emptyTitle}>No drivers added yet</Text>
            <Text style={styles.emptyText}>
              Add your first driver to start tracking attendance and trips.
            </Text>
            <Pressable
              testID="drivers-empty-add"
              onPress={() => router.push("/add-driver")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>+ Add Driver</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.listWrap}>
            {driverStats.map(({ driver, dcCount, revenue, todayStatus }) => {
              const chipBg =
                todayStatus === "present"
                  ? "#DCFCE7"
                  : todayStatus === "absent"
                    ? "#FEE2E2"
                    : todayStatus === "leave"
                      ? "#FEF3C7"
                      : colors.surfaceSecondary;
              const chipFg =
                todayStatus === "present"
                  ? "#166534"
                  : todayStatus === "absent"
                    ? "#991B1B"
                    : todayStatus === "leave"
                      ? "#92400E"
                      : colors.muted;
              return (
                <Pressable
                  key={driver.id}
                  testID={`drivers-row-${driver.id}`}
                  onPress={() => router.push(`/driver/${driver.id}`)}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(driver.name || "?").trim().charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name} numberOfLines={1}>
                        {driver.name}
                      </Text>
                      {driver.disabled ? (
                        <View
                          style={styles.disabledPill}
                          testID={`driver-disabled-${driver.id}`}
                        >
                          <Text style={styles.disabledPillText}>Disabled</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.meta} numberOfLines={1}>
                      {driver.phone || "No phone"}
                    </Text>
                    <View style={styles.metaRow}>
                      {driver.driverType === "rent" || driver.monthlySalary ? (
                        <Text style={styles.metaStrong} numberOfLines={1}>
                          {driver.driverType === "rent"
                            ? `₹${driver.dailyRent || 0}/day`
                            : `${formatCurrency(driver.monthlySalary || 0)}/mo`}
                        </Text>
                      ) : null}
                      {driver.dutyType ? (
                        <View style={styles.dutyTag}>
                          <Ionicons
                            name={
                              driver.dutyType === "24h"
                                ? "time-outline"
                                : driver.dutyType === "night"
                                  ? "moon-outline"
                                  : "sunny-outline"
                            }
                            size={12}
                            color={colors.onSurfaceTertiary}
                          />
                          <Text style={styles.dutyTagText}>
                            {driver.dutyType === "24h"
                              ? "24h"
                              : driver.dutyType === "night"
                                ? "Night"
                                : "Day"}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.pillsRow}>
                      {todayStatus ? (
                        <View style={[styles.attChip, { backgroundColor: chipBg }]}>
                          <Text style={[styles.attChipText, { color: chipFg }]}>
                            {todayStatus.charAt(0).toUpperCase() + todayStatus.slice(1)}
                          </Text>
                        </View>
                      ) : (
                        <Pressable
                          testID={`drivers-mark-today-${driver.id}`}
                          onPress={() => router.push("/attendance")}
                          hitSlop={6}
                          style={[styles.attChip, styles.markChip]}
                        >
                          <Ionicons name="time-outline" size={11} color={colors.warningStrong} />
                          <Text style={[styles.attChipText, { color: colors.warningStrong }]}>Mark today</Text>
                        </Pressable>
                      )}
                      {!isSupervisor ? (
                        <Text style={styles.tripCount} numberOfLines={1}>
                          {dcCount} trip{dcCount === 1 ? "" : "s"} · {shortInr(revenue)} revenue
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.muted}
                  />
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
      {!isSupervisor ? (
        <PrimaryFab
          testID="drivers-add-btn"
          label="Add Driver"
          collapsed={fab.collapsed}
          bottom={insets.bottom + spacing.lg}
          onPress={() => router.push("/add-driver")}
        />
      ) : null}
    </View>
  );
}

/** Compact rupee amount for list rows: ₹1.65L / ₹45.2K / ₹950. */
function shortInr(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(2).replace(/\.?0+$/, "")}Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(2).replace(/\.?0+$/, "")}L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return `₹${Math.round(n)}`;
}

function ActionCard({
  icon,
  label,
  hint,
  color,
  onPress,
  testID,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  hint: string;
  color: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionCard,
        pressed && { opacity: 0.9 },
      ]}
    >
      <View style={styles.actionIcon}>
        <Ionicons name={`${icon}-outline` as any} size={18} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.actionLabel} numberOfLines={1}>{label}</Text>
        <Text style={styles.actionHint} numberOfLines={1}>{hint}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notMarkedNote: {
    fontSize: 11.5,
    fontWeight: "600",
    color: colors.warningStrong,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  markChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: colors.warningBg,
  },
  avatarText: { fontSize: 16, fontWeight: "800", color: colors.brand },
  statsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  statCard: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "800",
  },
  statLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  statDot: { width: 6, height: 6, borderRadius: 3 },
  statLabel: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: colors.onSurfaceSecondary,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  metaStrong: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    flexShrink: 1,
  },
  dutyTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
  },
  dutyTagText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.onSurfaceTertiary,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  actionCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  actionLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  actionHint: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
    fontWeight: "600",
  },
  sectionHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  listWrap: { paddingHorizontal: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2, fontWeight: "600" },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  disabledPill: {
    backgroundColor: colors.errorBg,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  disabledPillText: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.error,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  pillsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  attChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  attChipText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  tripCount: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    flex: 1,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    marginTop: spacing.md,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    marginTop: spacing.md,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
});
