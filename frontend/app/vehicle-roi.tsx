import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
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

/**
 * Vehicle ROI Dashboard — compares net profit and idleness per vehicle
 * so an operator can spot under-performing assets. Sort options:
 *   • Profit — top earners first (default)
 *   • Idle   — most idle vehicles first (candidates for reassignment)
 *   • Trips  — busiest first
 */
type SortKey = "profit" | "idle" | "trips";

export default function VehicleRoiScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [rows, setRows] = useState<VehicleSummary[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("profit");

  const load = useCallback(async () => {
    const list = await getVehicleSummaries();
    setRows(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const sorted = useMemo(() => {
    const list = [...rows];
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
  }, [rows, sortBy]);

  const totals = useMemo(() => {
    const revenue = rows.reduce((s, r) => s + r.revenue, 0);
    const cogs = rows.reduce((s, r) => s + r.cogs, 0);
    const profit = rows.reduce((s, r) => s + r.netProfit, 0);
    const trips = rows.reduce((s, r) => s + r.tripCount, 0);
    return { revenue, cogs, profit, trips };
  }, [rows]);

  const maxAbsProfit = Math.max(
    ...sorted.map((r) => Math.abs(r.netProfit)),
    1,
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Vehicle ROI"
        subtitle="Profit per truck · idle days"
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
            {rows.length} {rows.length === 1 ? "vehicle" : "vehicles"} ·{" "}
            {totals.trips} trip{totals.trips === 1 ? "" : "s"} · Revenue{" "}
            {formatCurrency(totals.revenue)}
          </Text>
        </View>

        {/* Sort chips */}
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
            {summary.tripCount} trip{summary.tripCount === 1 ? "" : "s"} ·{" "}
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
  chipsRow: { marginTop: spacing.md, marginBottom: spacing.sm },
  chipsContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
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
