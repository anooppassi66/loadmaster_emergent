import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  formatDate,
  getVehicleSummaries,
} from "../src/store";
import type { VehicleSummary } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { useSyncedLoader } from "../src/sync";
import { ActionSheet } from "../src/ActionSheet";

/**
 * Vehicle ROI Dashboard — compares net profit and idleness per vehicle
 * so an operator can spot under-performing assets. Sort options:
 *   • Profit — top earners first (default)
 *   • Idle   — most idle vehicles first (candidates for reassignment)
 *   • Trips  — busiest first
 * Filter sheet narrows the window (This Month / Last Month / 30d / All)
 * and the outcome (Profitable / Loss / Idle 7d+).
 */
type SortKey = "profit" | "idle" | "trips";
type RangeKey = "all" | "month" | "lastMonth" | "30d";
type StatusKey = "all" | "profit" | "loss" | "idle7";

export default function VehicleRoiScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [rows, setRows] = useState<VehicleSummary[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("profit");
  const [range, setRange] = useState<RangeKey>("all");
  const [statusFilter, setStatusFilter] = useState<StatusKey>("all");
  const [filterOpen, setFilterOpen] = useState(false);

  const rangeWindow = useCallback((): { fromISO?: string; toISO?: string } => {
    const now = new Date();
    if (range === "all") return {};
    if (range === "month") {
      const from = new Date(now.getFullYear(), now.getMonth(), 1);
      return { fromISO: from.toISOString(), toISO: now.toISOString() };
    }
    if (range === "lastMonth") {
      const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      return { fromISO: from.toISOString(), toISO: to.toISOString() };
    }
    // 30d rolling window
    const from = new Date(now);
    from.setDate(from.getDate() - 29);
    from.setHours(0, 0, 0, 0);
    return { fromISO: from.toISOString(), toISO: now.toISOString() };
  }, [range]);

  const load = useCallback(async () => {
    const list = await getVehicleSummaries(rangeWindow());
    setRows(list);
  }, [rangeWindow]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const rangeLabel: Record<RangeKey, string> = {
    all: "All Time",
    month: "This Month",
    lastMonth: "Last Month",
    "30d": "Last 30 Days",
  };

  const activeFilterCount =
    (range !== "all" ? 1 : 0) + (statusFilter !== "all" ? 1 : 0);
  const resetFilters = useCallback(() => {
    setRange("all");
    setStatusFilter("all");
  }, []);

  const sorted = useMemo(() => {
    let list = [...rows];
    // Outcome filter
    if (statusFilter === "profit") list = list.filter((r) => r.netProfit > 0);
    else if (statusFilter === "loss") list = list.filter((r) => r.netProfit < 0);
    else if (statusFilter === "idle7")
      list = list.filter((r) => r.idleDays == null || r.idleDays >= 7);
    list.sort((a, b) => {
      if (sortBy === "profit") return b.netProfit - a.netProfit;
      if (sortBy === "idle") {
        // Vehicles with no trips (idle forever) sort to the very top.
        const ai = a.idleDays == null ? Number.POSITIVE_INFINITY : a.idleDays;
        const bi = b.idleDays == null ? Number.POSITIVE_INFINITY : b.idleDays;
        return bi - ai;
      }
      return b.tripCount - a.tripCount;
    });
    return list;
  }, [rows, sortBy, statusFilter]);

  const totals = useMemo(() => {
    const revenue = sorted.reduce((s, r) => s + r.revenue, 0);
    const cogs = sorted.reduce((s, r) => s + r.cogs, 0);
    const profit = sorted.reduce((s, r) => s + r.netProfit, 0);
    const trips = sorted.reduce((s, r) => s + r.tripCount, 0);
    return { revenue, cogs, profit, trips };
  }, [sorted]);

  const maxAbsProfit = Math.max(
    ...sorted.map((r) => Math.abs(r.netProfit)),
    1,
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Vehicle ROI"
        subtitle="Profit per truck  idle days"
        onBack={() => router.back()}
        right={
          <Pressable
            testID="vroi-add-vehicle"
            onPress={() => router.push("/add-vehicle")}
            style={styles.headerCta}
            hitSlop={8}
          >
            <Text style={styles.headerCtaText}>+ Vehicle</Text>
          </Pressable>
        }
      />
      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        {/* Overview */}
        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>Fleet Net Profit</Text>
          <Text
            testID="vroi-total-profit"
            style={[
              styles.summaryValue,
              {
                color:
                  totals.profit >= 0 ? colors.success : colors.error,
              },
            ]}
          >
            {formatCurrency(Math.abs(totals.profit))}
          </Text>
          <Text style={styles.summaryHint}>
            {sorted.length} {sorted.length === 1 ? "vehicle" : "vehicles"} {" "}
            {totals.trips} trip{totals.trips === 1 ? "" : "s"}  Revenue{" "}
            {formatCurrency(totals.revenue)}
            {range !== "all" ? `  ${rangeLabel[range]}` : ""}
          </Text>
        </View>

        {/* Sort chips + Filter button */}
        <View style={styles.sortFilterRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsRow}
            contentContainerStyle={styles.chipsContent}
          >
            {(
              [
                ["profit", "By Profit"],
                ["idle", "By Idle Days"],
                ["trips", "By Trips"],
              ] as [SortKey, string][]
            ).map(([key, label]) => (
              <Pressable
                key={key}
                testID={`vroi-sort-${key}`}
                onPress={() => setSortBy(key)}
                style={[
                  styles.chip,
                  sortBy === key && {
                    backgroundColor: colors.brand,
                    borderColor: colors.brand,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    sortBy === key && { color: colors.onBrand },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            testID="vroi-filter-btn"
            onPress={() => setFilterOpen(true)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.filterBtn,
              activeFilterCount > 0 && styles.filterBtnActive,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={
                activeFilterCount > 0 ? colors.brand : colors.onSurfaceSecondary
              }
            />
            {activeFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {activeFilterCount > 0 ? (
          <View style={styles.appliedRow}>
            {range !== "all" ? (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>
                  Period: {rangeLabel[range]}
                </Text>
                <Pressable
                  testID="vroi-chip-clear-range"
                  onPress={() => setRange("all")}
                  hitSlop={8}
                >
                  <Ionicons name="close" size={11} color={colors.brand} />
                </Pressable>
              </View>
            ) : null}
            {statusFilter !== "all" ? (
              <View style={styles.appliedChip}>
                <Text style={styles.appliedChipText}>
                  {statusFilter === "profit"
                    ? "Profitable only"
                    : statusFilter === "loss"
                      ? "Loss-making only"
                      : "Idle 7+ days"}
                </Text>
                <Pressable
                  testID="vroi-chip-clear-status"
                  onPress={() => setStatusFilter("all")}
                  hitSlop={8}
                >
                  <Ionicons name="close" size={11} color={colors.brand} />
                </Pressable>
              </View>
            ) : null}
            <Pressable
              testID="vroi-reset-filters"
              onPress={resetFilters}
              style={({ pressed }) => [
                styles.resetAllBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.resetAllText}>Reset</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Cards */}
        <View style={styles.section}>
          {sorted.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons
                name="car-outline"
                size={36}
                color={colors.muted}
              />
              <Text style={styles.emptyTitle}>No vehicles yet</Text>
              <Text style={styles.emptyText}>
                Add a vehicle from the header, then log a trip to see its
                revenue, cost and profit here.
              </Text>
              <Pressable
                testID="vroi-empty-add"
                onPress={() => router.push("/add-vehicle")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>+ Add Vehicle</Text>
              </Pressable>
            </View>
          ) : (
            sorted.map((r) => (
              <VehicleCard
                key={r.vehicle.id}
                summary={r}
                maxAbsProfit={maxAbsProfit}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* Filter By — period + outcome */}
      <ActionSheet
        testID="vroi-filter-sheet"
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filter by"
        subtitle={
          activeFilterCount > 0
            ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} applied`
            : "Narrow the ROI list"
        }
        actions={[
          ...(["all", "month", "lastMonth", "30d"] as RangeKey[]).map((k) => ({
            key: `range-${k}`,
            label: `Period: ${rangeLabel[k]}${range === k ? " ✓" : ""}`,
            icon: "📅",
            tone: (range === k ? "brand" : "default") as "brand" | "default",
            testID: `vroi-filter-range-${k}`,
            onPress: () => setRange(k),
          })),
          {
            key: "status-profit",
            label: `Profitable only${statusFilter === "profit" ? " ✓" : ""}`,
            icon: "📈",
            tone: statusFilter === "profit" ? "brand" : "default",
            testID: "vroi-filter-profit",
            onPress: () =>
              setStatusFilter(statusFilter === "profit" ? "all" : "profit"),
          },
          {
            key: "status-loss",
            label: `Loss-making only${statusFilter === "loss" ? " ✓" : ""}`,
            icon: "📉",
            tone: statusFilter === "loss" ? "brand" : "default",
            testID: "vroi-filter-loss",
            onPress: () =>
              setStatusFilter(statusFilter === "loss" ? "all" : "loss"),
          },
          {
            key: "status-idle",
            label: `Idle 7+ days${statusFilter === "idle7" ? " ✓" : ""}`,
            icon: "🅿️",
            tone: statusFilter === "idle7" ? "brand" : "default",
            testID: "vroi-filter-idle",
            onPress: () =>
              setStatusFilter(statusFilter === "idle7" ? "all" : "idle7"),
          },
          ...(activeFilterCount > 0
            ? [
                {
                  key: "reset",
                  label: "Reset all filters",
                  icon: "♻️",
                  tone: "danger" as const,
                  testID: "vroi-filter-reset",
                  onPress: resetFilters,
                },
              ]
            : []),
        ]}
      />
    </View>
  );
}

function VehicleCard({
  summary,
  maxAbsProfit,
}: {
  summary: VehicleSummary;
  maxAbsProfit: number;
}) {
  const positive = summary.netProfit >= 0;
  const pct = Math.min(
    100,
    (Math.abs(summary.netProfit) / maxAbsProfit) * 100,
  );
  const idleTone =
    summary.idleDays == null
      ? "danger"
      : summary.idleDays <= 3
        ? "success"
        : summary.idleDays <= 14
          ? "warn"
          : "danger";
  const idleLabel =
    summary.idleDays == null
      ? "No trips yet"
      : summary.idleDays === 0
        ? "Active today"
        : `Idle ${summary.idleDays}d`;
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {summary.vehicle.number}
          </Text>
          <Text style={styles.cardSub}>
            {summary.tripCount} trip{summary.tripCount === 1 ? "" : "s"} {" "}
            {summary.lastTripDate
              ? `Last ${formatDate(summary.lastTripDate)}`
              : "No trips"}
          </Text>
        </View>
        <View
          style={[
            styles.idlePill,
            idleTone === "success" && styles.idlePillSuccess,
            idleTone === "warn" && styles.idlePillWarn,
            idleTone === "danger" && styles.idlePillDanger,
          ]}
        >
          <Text
            style={[
              styles.idlePillText,
              idleTone === "success" && { color: "#065F46" },
              idleTone === "warn" && { color: "#92400E" },
              idleTone === "danger" && { color: "#991B1B" },
            ]}
          >
            {idleLabel}
          </Text>
        </View>
      </View>

      <View style={styles.metricRow}>
        <View style={styles.metric}>
          <Text style={styles.metricLabel}>Revenue</Text>
          <Text style={[styles.metricValue, { color: colors.success }]}>
            {formatCurrency(summary.revenue)}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricLabel}>Cost</Text>
          <Text style={[styles.metricValue, { color: "#B45309" }]}>
            {formatCurrency(summary.cogs)}
          </Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricLabel}>
            Net {positive ? "Profit" : "Loss"}
          </Text>
          <Text
            style={[
              styles.metricValue,
              { color: positive ? colors.success : colors.error },
            ]}
          >
            {formatCurrency(Math.abs(summary.netProfit))}
          </Text>
        </View>
      </View>

      <View style={styles.barTrack}>
        <View
          style={[
            styles.barFill,
            {
              width: `${pct}%`,
              backgroundColor: positive ? colors.success : colors.error,
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerCta: {
    backgroundColor: "#FFFFFF22",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  headerCtaText: { color: "#FFFFFF", fontWeight: "800", fontSize: 12 },
  summary: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  summaryLabel: {
    fontSize: 11,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  summaryValue: {
    fontFamily: monoFont,
    fontSize: 28,
    fontWeight: "900",
    marginTop: 4,
  },
  summaryHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    textAlign: "center",
  },
  chipsRow: { marginTop: spacing.md, marginBottom: spacing.sm, flex: 1 },
  chipsContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
  },
  sortFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: spacing.lg,
    gap: spacing.sm,
  },
  filterBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.md - 4,
  },
  filterBtnActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandTertiary,
  },
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.brand,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  appliedRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brand,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 260,
  },
  appliedChipText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  resetAllBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  resetAllText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.error,
    textDecorationLine: "underline",
  },
  chip: {
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: {
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
    fontSize: 12,
  },
  section: { paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 10,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.5,
  },
  cardSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  idlePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  idlePillSuccess: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  idlePillWarn: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FCD34D",
  },
  idlePillDanger: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
  },
  idlePillText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  metricRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  metric: { flex: 1 },
  metricLabel: {
    fontSize: 10,
    color: colors.muted,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 2,
  },
  barTrack: {
    height: 6,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 999,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 999,
  },
  emptyCard: {
    alignItems: "center",
    padding: spacing.xl,
    marginTop: spacing.md,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    marginTop: 8,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
    textAlign: "center",
    marginBottom: spacing.md,
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
});
