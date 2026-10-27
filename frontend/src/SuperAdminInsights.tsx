import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing, type } from "./theme";
import { formatCurrency } from "./store";
import type { Payment, Trip, User } from "./types";
import { pickAvatarColor } from "./CustomerCard";

/**
 * Super Admin insights — the analytics half of the Command Center
 * (client's reference-dashboard request, Oct 2026, adapted to mobile).
 *
 *   • This Month / Last Month toggle
 *   • 2×2 stat cards (Total Trips, Total Received, Total Outstanding,
 *     Active Users) with vs-last-month deltas
 *   • Trips Overview — per-day bar chart for the selected month
 *   • Material Wise Trips — top-5 horizontal bars (readable on a phone,
 *     unlike a donut)
 *   • Recent Trips / Recent Users (top 5 each, View All)
 *   • Quick Sections — 6 shortcut tiles into the main app areas
 *
 * Trip/payment figures follow the active tenant scope (All Tenants or
 * one tenant); user counts are platform-wide. Pure read-only views over
 * the already-synced local data — no new backend logic, roles or
 * permissions. Theme tokens only (no new fonts/colors beyond the
 * tile palette already used on Home).
 */

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MAT_COLORS = ["#2563EB", "#16A34A", "#F59E0B", "#DC2626", "#7C3AED"];

function inMonth(iso: string | undefined, y: number, m: number): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  return (
    !isNaN(d.getTime()) && d.getFullYear() === y && d.getMonth() === m
  );
}

function ddMMM(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function roleLabel(r?: string): string {
  if (r === "super_admin") return "Super Admin";
  if (r === "admin") return "Admin";
  if (r === "supervisor") return "Supervisor";
  return "Driver";
}

function tripStatus(t: Trip): { label: string; bg: string; fg: string } {
  switch (t.status) {
    case "published":
    case "completed":
      return { label: "Completed", bg: colors.successBg, fg: colors.success };
    case "new":
    case "loading":
      return { label: "In Progress", bg: colors.brandTertiary, fg: colors.brandPrimary };
    case "cancelled":
      return { label: "Cancelled", bg: colors.errorBg, fg: colors.error };
    default:
      return { label: "Pending", bg: "#FEF3C7", fg: "#B45309" };
  }
}

function userStatus(u: User): { label: string; bg: string; fg: string } {
  if ((u.status || "active") === "pending")
    return { label: "Pending", bg: "#FEF3C7", fg: "#B45309" };
  if (u.status === "rejected" || u.disabled)
    return { label: "Inactive", bg: colors.errorBg, fg: colors.error };
  return { label: "Active", bg: colors.successBg, fg: colors.success };
}

function Delta({
  cur,
  prev,
  suffix,
}: {
  cur: number;
  prev: number;
  suffix: string;
}) {
  if (prev <= 0) {
    return (
      <Text style={s.deltaFlat}>
        {cur > 0 ? `new ${suffix}` : `no change ${suffix}`}
      </Text>
    );
  }
  const pct = Math.round(((cur - prev) / prev) * 100);
  const up = pct >= 0;
  return (
    <Text style={[s.delta, { color: up ? colors.success : colors.error }]}>
      {up ? "↑" : "↓"} {Math.abs(pct)}%{" "}
      <Text style={s.deltaSuffix}>{suffix}</Text>
    </Text>
  );
}

const SECTIONS: {
  key: string;
  label: string;
  icon: string;
  color: string;
  route: string;
}[] = [
  { key: "trips", label: "Trips", icon: "map-outline", color: "#2563EB", route: "/(tabs)/trips" },
  { key: "customers", label: "Customers", icon: "people-outline", color: "#7C3AED", route: "/(tabs)/customers" },
  { key: "users", label: "Users", icon: "person-add-outline", color: "#16A34A", route: "/users" },
  { key: "payments", label: "Payments", icon: "card-outline", color: "#0891B2", route: "/payments" },
  { key: "reports", label: "Reports", icon: "bar-chart-outline", color: "#0D9488", route: "/customer-report" },
  { key: "expenses", label: "Expenses", icon: "receipt-outline", color: "#DC2626", route: "/add-expense" },
  { key: "manage", label: "Manage", icon: "menu", color: "#3B82F6", route: "/manage" },
];

export function SuperAdminInsights({
  trips,
  payments,
  users,
  activeTenant,
  outstanding,
}: {
  trips: Trip[];
  payments: Payment[];
  users: User[];
  activeTenant: string | null;
  outstanding: number;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 720;
  const [monthOffset, setMonthOffset] = useState<0 | 1>(0);

  // Selected month + previous month (for deltas).
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() - monthOffset, 1);
  const prev = new Date(target.getFullYear(), target.getMonth() - 1, 1);
  const ty = target.getFullYear();
  const tm = target.getMonth();
  const py = prev.getFullYear();
  const pm = prev.getMonth();
  const monthLabel = `${MONTHS[tm]} ${ty}`;

  // Tenant scope: All Tenants (null) shows everything; a picked tenant
  // narrows trips/payments. User counts stay platform-wide.
  const scopedTrips = useMemo(
    () => (activeTenant ? trips.filter((t) => t.adminId === activeTenant) : trips),
    [trips, activeTenant],
  );
  const scopedPays = useMemo(
    () => (activeTenant ? payments.filter((p) => p.adminId === activeTenant) : payments),
    [payments, activeTenant],
  );

  const monthTrips = useMemo(
    () => scopedTrips.filter((t) => inMonth(t.date, ty, tm)),
    [scopedTrips, ty, tm],
  );
  const prevMonthTrips = useMemo(
    () => scopedTrips.filter((t) => inMonth(t.date, py, pm)),
    [scopedTrips, py, pm],
  );
  const received = useMemo(
    () =>
      scopedPays
        .filter((p) => inMonth(p.date, ty, tm))
        .reduce((sum, p) => sum + (p.amount || 0), 0),
    [scopedPays, ty, tm],
  );
  const prevReceived = useMemo(
    () =>
      scopedPays
        .filter((p) => inMonth(p.date, py, pm))
        .reduce((sum, p) => sum + (p.amount || 0), 0),
    [scopedPays, py, pm],
  );

  const activeUsers = useMemo(
    () =>
      users.filter(
        (u) => !u.disabled && (u.status || "active") === "active",
      ).length,
    [users],
  );
  const newUsersThisMonth = useMemo(
    () => users.filter((u) => inMonth(u.createdAt, ty, tm)).length,
    [users, ty, tm],
  );

  // Per-day trip counts for the bar chart.
  const daysInMonth = new Date(ty, tm + 1, 0).getDate();
  const perDay = useMemo(() => {
    const arr = new Array(daysInMonth).fill(0);
    for (const t of monthTrips) {
      const d = new Date(t.date);
      if (!isNaN(d.getTime())) arr[d.getDate() - 1] += 1;
    }
    return arr;
  }, [monthTrips, daysInMonth]);
  const maxDay = Math.max(1, ...perDay);

  // Top 5 materials by trip count.
  const topMaterials = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of monthTrips) {
      const k = t.materialName || "Other";
      map[k] = (map[k] || 0) + 1;
    }
    return Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [monthTrips]);
  const maxMat = Math.max(1, ...topMaterials.map(([, v]) => v));

  const recentTrips = useMemo(
    () =>
      [...scopedTrips]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 5),
    [scopedTrips],
  );
  const recentUsers = useMemo(
    () =>
      [...users]
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() -
            new Date(a.createdAt || 0).getTime(),
        )
        .slice(0, 5),
    [users],
  );

  return (
    <View testID="sa-insights">
      {/* Month toggle */}
      <View style={s.toggleRow}>
        <Text style={s.blockTitle}>OVERVIEW</Text>
        <View style={s.toggle}>
          {(["This Month", "Last Month"] as const).map((lbl, i) => (
            <Pressable
              key={lbl}
              testID={`sa-month-${i}`}
              onPress={() => setMonthOffset(i as 0 | 1)}
              style={[s.togglePill, monthOffset === i && s.togglePillOn]}
            >
              <Text
                style={[s.toggleText, monthOffset === i && s.toggleTextOn]}
              >
                {lbl}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* 2×2 stat cards (4-in-a-row on tablets/desktop) */}
      <View style={s.statsGrid}>
        <View style={[s.statCard, wide && s.statCardWide]} testID="sa-stat-trips">
          <View style={[s.statIcon, { backgroundColor: colors.brandTertiary }]}>
            <Ionicons name="cube-outline" size={17} color={colors.brandPrimary} />
          </View>
          <Text style={s.statLabel}>Total Trips</Text>
          <Text style={s.statValue}>{monthTrips.length}</Text>
          <Delta cur={monthTrips.length} prev={prevMonthTrips.length} suffix="vs last month" />
        </View>
        <View style={[s.statCard, wide && s.statCardWide]} testID="sa-stat-received">
          <View style={[s.statIcon, { backgroundColor: colors.successBg }]}>
            <Ionicons name="cash-outline" size={17} color={colors.success} />
          </View>
          <Text style={s.statLabel}>Total Received</Text>
          <Text style={s.statValue}>{formatCurrency(received)}</Text>
          <Delta cur={received} prev={prevReceived} suffix="vs last month" />
        </View>
        <View style={[s.statCard, wide && s.statCardWide]} testID="sa-stat-outstanding">
          <View style={[s.statIcon, { backgroundColor: colors.errorBg }]}>
            <Ionicons name="document-text-outline" size={17} color={colors.error} />
          </View>
          <Text style={s.statLabel}>Total Outstanding</Text>
          <Text style={s.statValue}>{formatCurrency(outstanding)}</Text>
          <Text style={s.deltaFlat}>as of now</Text>
        </View>
        <View style={[s.statCard, wide && s.statCardWide]} testID="sa-stat-users">
          <View style={[s.statIcon, { backgroundColor: "#FEF3C7" }]}>
            <Ionicons name="people-outline" size={17} color="#B45309" />
          </View>
          <Text style={s.statLabel}>Active Users</Text>
          <Text style={s.statValue}>{activeUsers}</Text>
          <Text style={s.deltaFlat}>
            {newUsersThisMonth > 0
              ? `+${newUsersThisMonth} new ${monthOffset === 0 ? "this" : "that"} month`
              : "platform-wide"}
          </Text>
        </View>
      </View>

      {/* Trips Overview — per-day bars for the selected month */}
      <View style={s.card} testID="sa-trips-chart">
        <View style={s.cardHeadRow}>
          <Text style={s.cardTitle}>Trips Overview</Text>
          <View style={s.monthChip}>
            <Text style={s.monthChipText}>{monthLabel}</Text>
          </View>
        </View>
        <View style={s.chartRow}>
          {perDay.map((v, i) => (
            <View key={i} style={s.barCol}>
              <View
                style={[
                  s.bar,
                  {
                    height: Math.max(2, Math.round((v / maxDay) * 72)),
                    backgroundColor:
                      v > 0 ? colors.brandPrimary : colors.divider,
                  },
                ]}
              />
            </View>
          ))}
        </View>
        <View style={s.chartAxis}>
          <Text style={s.axisText}>1</Text>
          <Text style={s.axisText}>{Math.round(daysInMonth / 2)}</Text>
          <Text style={s.axisText}>
            {daysInMonth} {MONTHS[tm]}
          </Text>
        </View>
      </View>

      {/* Material Wise Trips — top 5 horizontal bars */}
      {topMaterials.length > 0 ? (
        <View style={s.card} testID="sa-materials-card">
          <View style={s.cardHeadRow}>
            <Text style={s.cardTitle}>Material Wise Trips</Text>
            <View style={s.monthChip}>
              <Text style={s.monthChipText}>
                {monthTrips.length} trips
              </Text>
            </View>
          </View>
          {topMaterials.map(([name, count], i) => (
            <View key={name} style={s.matRow}>
              <View
                style={[s.matDot, { backgroundColor: MAT_COLORS[i % MAT_COLORS.length] }]}
              />
              <Text style={s.matName} numberOfLines={1}>
                {name}
              </Text>
              <View style={s.matTrack}>
                <View
                  style={[
                    s.matBar,
                    {
                      width: `${Math.max(6, (count / maxMat) * 100)}%`,
                      backgroundColor: MAT_COLORS[i % MAT_COLORS.length],
                    },
                  ]}
                />
              </View>
              <Text style={s.matCount}>{count}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Recent Trips */}
      <View style={s.card} testID="sa-recent-trips">
        <View style={s.cardHeadRow}>
          <Text style={s.cardTitle}>Recent Trips</Text>
          <Pressable
            testID="sa-recent-trips-all"
            onPress={() => router.push("/(tabs)/trips")}
            hitSlop={8}
          >
            <Text style={s.linkText}>View All</Text>
          </Pressable>
        </View>
        {recentTrips.length === 0 ? (
          <Text style={s.emptyText}>No trips yet</Text>
        ) : (
          recentTrips.map((t) => {
            const st = tripStatus(t);
            return (
              <View key={t.id} style={s.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    {t.customerName || "Customer"}
                    <Text style={s.rowMeta}>
                      {t.vehicleNumber ? `  ${t.vehicleNumber}` : ""}
                    </Text>
                  </Text>
                  <Text style={s.rowMeta} numberOfLines={1}>
                    {ddMMM(t.date)}
                    {t.materialName ? `  ${t.materialName}` : ""}
                    {t.quantity ? `  ${t.quantity}T` : ""}
                  </Text>
                </View>
                <View style={[s.pill, { backgroundColor: st.bg }]}>
                  <Text style={[s.pillText, { color: st.fg }]}>{st.label}</Text>
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Recent Users */}
      <View style={s.card} testID="sa-recent-users">
        <View style={s.cardHeadRow}>
          <Text style={s.cardTitle}>Recent Users</Text>
          <Pressable
            testID="sa-recent-users-all"
            onPress={() => router.push("/users")}
            hitSlop={8}
          >
            <Text style={s.linkText}>View All</Text>
          </Pressable>
        </View>
        {recentUsers.length === 0 ? (
          <Text style={s.emptyText}>No users yet</Text>
        ) : (
          recentUsers.map((u) => {
            const st = userStatus(u);
            const av = pickAvatarColor(u.name || u.phone);
            return (
              <View key={u.id} style={s.listRow}>
                <View style={[s.avatar, { backgroundColor: av.bg }]}>
                  <Text style={[s.avatarText, { color: av.fg }]}>
                    {(u.name || "?").charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    {u.name}
                    <Text style={s.rowMeta}>{`  ${roleLabel(u.role)}`}</Text>
                  </Text>
                  <Text style={s.rowMeta} numberOfLines={1}>
                    {u.phone}
                  </Text>
                </View>
                <View style={[s.pill, { backgroundColor: st.bg }]}>
                  <Text style={[s.pillText, { color: st.fg }]}>{st.label}</Text>
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

/** Quick Sections — shortcut tiles into the main areas (shown at the
 *  top of the Super Admin dashboard). */
export function SuperAdminQuickSections() {
  const router = useRouter();
  return (
    <View testID="sa-quick-sections">
      <Text style={s.blockTitle}>QUICK SECTIONS</Text>
      <View style={s.sectionsGrid}>
        {SECTIONS.map((sec) => (
          <Pressable
            key={sec.key}
            testID={`sa-section-${sec.key}`}
            onPress={() => router.push(sec.route as any)}
            style={({ pressed }) => [
              s.sectionTile,
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={[s.sectionIcon, { backgroundColor: `${sec.color}1A` }]}>
              <Ionicons name={sec.icon as any} size={18} color={sec.color} />
            </View>
            <Text style={s.sectionLabel}>{sec.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  blockTitle: {
    ...type.sectionHead,
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.sm,
  },
  toggle: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    // Concrete radii (not radius.pill/999) — extreme radii fall back to
    // rectangles on Android in Expo Go.
    borderRadius: 14,
    padding: 2,
    marginBottom: spacing.sm,
  },
  togglePill: {
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 1,
  },
  togglePillOn: {
    backgroundColor: colors.brand,
  },
  toggleText: {
    ...type.meta,
    fontWeight: "600",
    color: colors.muted,
  },
  toggleTextOn: {
    color: colors.onBrand,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statCard: {
    flexBasis: "48%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  statCardWide: {
    flexBasis: "23%",
  },
  statIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  statLabel: {
    ...type.meta,
    color: colors.muted,
  },
  statValue: {
    ...type.statAmount,
    color: colors.onSurface,
    marginTop: 1,
  },
  delta: {
    ...type.meta,
    fontWeight: "700",
    marginTop: spacing.xs,
  },
  deltaSuffix: {
    ...type.meta,
    color: colors.muted,
    fontWeight: "400",
  },
  deltaFlat: {
    ...type.meta,
    color: colors.muted,
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  cardHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  cardTitle: {
    ...type.cardTitle,
    color: colors.onSurface,
  },
  monthChip: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 9,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  monthChipText: {
    ...type.meta,
    fontWeight: "600",
    color: colors.muted,
  },
  chartRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    height: 76,
    gap: 1,
  },
  barCol: {
    flex: 1,
    justifyContent: "flex-end",
  },
  bar: {
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  chartAxis: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
  },
  axisText: {
    ...type.meta,
    color: colors.muted,
  },
  matRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xs + 2,
  },
  matDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  matName: {
    ...type.body,
    color: colors.onSurface,
    width: 86,
  },
  matTrack: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
  },
  matBar: {
    height: "100%",
    borderRadius: 5,
  },
  matCount: {
    ...type.meta,
    fontWeight: "700",
    color: colors.onSurface,
    width: 26,
    textAlign: "right",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  rowTitle: {
    ...type.body,
    fontWeight: "600",
    color: colors.onSurface,
  },
  rowMeta: {
    ...type.meta,
    color: colors.muted,
    marginTop: 1,
  },
  pill: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  pillText: {
    ...type.meta,
    fontWeight: "700",
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    ...type.body,
    fontWeight: "700",
  },
  linkText: {
    ...type.meta,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
  emptyText: {
    ...type.body,
    color: colors.muted,
    paddingVertical: spacing.sm,
  },
  sectionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  sectionTile: {
    flexBasis: "31.5%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    paddingVertical: spacing.md,
    gap: spacing.xs + 2,
  },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: {
    ...type.meta,
    fontWeight: "600",
    color: colors.onSurface,
  },
});
