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
import { LinearGradient } from "expo-linear-gradient";
import {
  formatCurrency,
  getDailyPnL,
  getDriverSummaries,
} from "../../src/store";
import type { DayPnL, DriverSummary } from "../../src/store";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../../src/theme";

type Range = "7d" | "30d" | "all";

function formatDayLabel(key: string): string {
  const [y, m, d] = key.split("-");
  return `${d}-${m}-${y}`;
}

export default function PnLScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [days, setDays] = useState<DayPnL[]>([]);
  const [driverStats, setDriverStats] = useState<DriverSummary[]>([]);
  const [range, setRange] = useState<Range>("30d");

  const load = useCallback(async () => {
    const [d, ds] = await Promise.all([getDailyPnL(), getDriverSummaries()]);
    setDays(d);
    setDriverStats(ds.sort((a, b) => b.tripCount - a.tripCount));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    if (range === "all") return days;
    const now = new Date();
    const cutoff = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - (range === "7d" ? 6 : 29),
    );
    return days.filter((d) => new Date(d.date + "T00:00:00") >= cutoff);
  }, [days, range]);

  const rangeTotals = useMemo(() => {
    return filtered.reduce(
      (acc, d) => ({
        revenue: acc.revenue + d.revenue,
        cogs: acc.cogs + d.cogs,
        grossProfit: acc.grossProfit + d.grossProfit,
        expenses: acc.expenses + d.expenses,
        netProfit: acc.netProfit + d.netProfit,
      }),
      { revenue: 0, cogs: 0, grossProfit: 0, expenses: 0, netProfit: 0 },
    );
  }, [filtered]);

  const maxAbs = useMemo(() => {
    if (filtered.length === 0) return 1;
    return Math.max(
      ...filtered.map((d) => Math.max(Math.abs(d.netProfit), d.revenue, d.expenses)),
      1,
    );
  }, [filtered]);

  const isPositive = rangeTotals.netProfit >= 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Profit & Loss"
        subtitle="Daily business performance"
        right={
          <Pressable
            testID="pnl-add-expense-btn"
            onPress={() => router.push("/add-expense")}
            style={styles.headerCta}
            hitSlop={8}
          >
            <Text style={styles.headerCtaText}>+ Expense</Text>
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        {/* Hero net profit card */}
        <LinearGradient
          colors={
            isPositive
              ? ["#166534", "#16A34A"]
              : ["#7F1D1D", "#DC2626"]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <Text style={styles.heroLabel}>
            Net {isPositive ? "Profit" : "Loss"}{" "}
            <Text style={styles.heroRange}>· {rangeLabel(range)}</Text>
          </Text>
          <Text testID="pnl-net-profit" style={styles.heroValue}>
            {formatCurrency(Math.abs(rangeTotals.netProfit))}
          </Text>
          <View style={styles.heroRow}>
            <HeroCell
              label="Revenue"
              value={formatCurrency(rangeTotals.revenue)}
              testID="pnl-revenue"
            />
            <View style={styles.vDiv} />
            <HeroCell
              label="COGS"
              value={formatCurrency(rangeTotals.cogs)}
              testID="pnl-cogs"
            />
            <View style={styles.vDiv} />
            <HeroCell
              label="Expenses"
              value={formatCurrency(rangeTotals.expenses)}
              testID="pnl-expenses"
            />
          </View>
        </LinearGradient>

        {/* Range chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsRow}
          contentContainerStyle={styles.chipsContent}
        >
          {(["7d", "30d", "all"] as Range[]).map((r) => (
            <Pressable
              key={r}
              testID={`pnl-range-${r}`}
              onPress={() => setRange(r)}
              style={[
                styles.chip,
                range === r && {
                  backgroundColor: colors.brand,
                  borderColor: colors.brand,
                },
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  range === r && { color: colors.onBrand },
                ]}
              >
                {rangeLabel(r)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Breakdown card */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Daily Breakdown</Text>
          {filtered.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No activity yet</Text>
              <Text style={styles.emptyText}>
                Log a trip with a cost, or record an expense to see your daily P&L.
              </Text>
              <View style={styles.emptyCtaRow}>
                <Pressable
                  testID="pnl-empty-add-trip"
                  onPress={() => router.push("/add-trip")}
                  style={[styles.emptyCta, { backgroundColor: colors.brand }]}
                >
                  <Text style={styles.emptyCtaText}>+ Trip</Text>
                </Pressable>
                <View style={{ width: spacing.sm }} />
                <Pressable
                  testID="pnl-empty-add-expense"
                  onPress={() => router.push("/add-expense")}
                  style={[styles.emptyCta, { backgroundColor: colors.error }]}
                >
                  <Text style={styles.emptyCtaText}>+ Expense</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            filtered.map((d) => (
              <DayCard key={d.date} day={d} maxAbs={maxAbs} />
            ))
          )}
        </View>

        {/* Driver Performance */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Driver Performance</Text>
            <Pressable
              testID="pnl-manage-drivers"
              onPress={() => router.push("/add-driver")}
            >
              <Text style={styles.link}>Manage →</Text>
            </Pressable>
          </View>
          {driverStats.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No drivers yet</Text>
              <Text style={styles.emptyText}>
                Add drivers to track their trip count and expenses side by side.
              </Text>
              <Pressable
                testID="pnl-empty-add-driver"
                onPress={() => router.push("/add-driver")}
                style={[styles.emptyCta, { backgroundColor: colors.brand }]}
              >
                <Text style={styles.emptyCtaText}>+ Add Driver</Text>
              </Pressable>
            </View>
          ) : (
            <DriverGrid data={driverStats} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function DriverGrid({ data }: { data: DriverSummary[] }) {
  const router = useRouter();
  const maxRevenue = Math.max(...data.map((d) => d.revenue), 1);
  return (
    <View>
      {data.map((d, idx) => {
        const net = d.revenue - d.expenses;
        const positive = net >= 0;
        const revenuePct = Math.min(100, (d.revenue / maxRevenue) * 100);
        return (
          <Pressable
            key={d.driver.id}
            testID={`pnl-driver-${d.driver.id}`}
            onPress={() => router.push(`/driver/${d.driver.id}`)}
            style={({ pressed }) => [styles.driverCard, pressed && { opacity: 0.9 }]}
          >
            {/* Rank badge */}
            <View style={styles.driverHead}>
              <View style={styles.driverAvatar}>
                <Text style={styles.driverAvatarText}>
                  {d.driver.name.charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.driverNameRow}>
                  <Text style={styles.driverName}>{d.driver.name}</Text>
                  {idx === 0 && d.tripCount > 0 ? (
                    <View style={styles.topBadge}>
                      <Text style={styles.topBadgeText}>★ TOP</Text>
                    </View>
                  ) : null}
                </View>
                {d.driver.phone ? (
                  <Text style={styles.driverSub}>📞 {d.driver.phone}</Text>
                ) : null}
              </View>
              <View style={styles.tripCountBadge}>
                <Text style={styles.tripCountValue}>{d.tripCount}</Text>
                <Text style={styles.tripCountLabel}>
                  {d.tripCount === 1 ? "trip" : "trips"}
                </Text>
              </View>
            </View>

            {/* Revenue bar */}
            <View style={styles.driverBarTrack}>
              <View
                style={[
                  styles.barFillBig,
                  { width: `${revenuePct}%`, backgroundColor: colors.success },
                ]}
              />
            </View>

            {/* Stats grid */}
            <View style={styles.driverStatsGrid}>
              <StatCell
                label="Revenue"
                value={formatCurrency(d.revenue)}
                tint={colors.success}
              />
              <View style={styles.hDiv} />
              <StatCell
                label="Expenses"
                value={formatCurrency(d.expenses)}
                tint={colors.error}
              />
              <View style={styles.hDiv} />
              <StatCell
                label={positive ? "Profit" : "Loss"}
                value={formatCurrency(Math.abs(net))}
                tint={positive ? colors.success : colors.error}
                bold
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function StatCell({
  label,
  value,
  tint,
  bold,
}: {
  label: string;
  value: string;
  tint: string;
  bold?: boolean;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text
        style={[
          styles.statValue,
          { color: tint, fontSize: bold ? 14 : 12 },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function HeroCell({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.heroCellLabel}>{label}</Text>
      <Text testID={testID} style={styles.heroCellValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function DayCard({ day, maxAbs }: { day: DayPnL; maxAbs: number }) {
  const positive = day.netProfit >= 0;
  const revenuePct = Math.min(100, (day.revenue / maxAbs) * 100);
  const cogsPct = Math.min(100, (day.cogs / maxAbs) * 100);
  const expensesPct = Math.min(100, (day.expenses / maxAbs) * 100);
  return (
    <View style={styles.dayCard} testID={`pnl-day-${day.date}`}>
      <View style={styles.dayHead}>
        <View>
          <Text style={styles.dayDate}>{formatDayLabel(day.date)}</Text>
          <Text style={styles.dayHint}>
            {day.tripCount} {day.tripCount === 1 ? "trip" : "trips"}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text
            style={[
              styles.dayNet,
              { color: positive ? colors.success : colors.error },
            ]}
          >
            {positive ? "+" : "−"}
            {formatCurrency(Math.abs(day.netProfit))}
          </Text>
          <Text style={styles.dayHint}>Net {positive ? "Profit" : "Loss"}</Text>
        </View>
      </View>
      <View style={{ marginTop: spacing.sm }}>
        <BarRow
          label="Revenue"
          value={formatCurrency(day.revenue)}
          pct={revenuePct}
          color={colors.success}
        />
        <BarRow
          label="COGS"
          value={formatCurrency(day.cogs)}
          pct={cogsPct}
          color={colors.warning}
        />
        <BarRow
          label="Expenses"
          value={formatCurrency(day.expenses)}
          pct={expensesPct}
          color={colors.error}
        />
      </View>
    </View>
  );
}

function BarRow({
  label,
  value,
  pct,
  color,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
}) {
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{label}</Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.barValue}>{value}</Text>
    </View>
  );
}

function rangeLabel(r: Range): string {
  if (r === "7d") return "Last 7 days";
  if (r === "30d") return "Last 30 days";
  return "All time";
}

const styles = StyleSheet.create({
  headerCta: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  headerCtaText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  hero: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  heroLabel: {
    color: "#DCFCE7",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  heroRange: { color: "rgba(255,255,255,0.65)", fontWeight: "600" },
  heroValue: {
    fontFamily: monoFont,
    color: "#fff",
    fontSize: 32,
    fontWeight: "800",
    marginTop: spacing.xs,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.lg,
  },
  vDiv: {
    width: 1,
    height: 34,
    backgroundColor: "rgba(255,255,255,0.2)",
    marginHorizontal: spacing.xs,
  },
  heroCellLabel: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 10.5,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    fontWeight: "800",
    marginBottom: 4,
  },
  heroCellValue: {
    fontFamily: monoFont,
    color: "#fff",
    fontSize: 12,
    fontWeight: "800",
  },
  chipsRow: { marginTop: spacing.md, marginBottom: spacing.sm },
  chipsContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
  },
  chip: {
    flexShrink: 0,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chipText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 12 },
  section: { paddingHorizontal: spacing.lg, marginTop: spacing.md },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  link: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  sectionTitle: {
    color: colors.onSurface,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: spacing.md,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
  },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  emptyText: {
    color: colors.muted,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    textAlign: "center",
  },
  emptyCtaRow: { flexDirection: "row" },
  emptyCta: {
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
  dayCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  dayHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dayDate: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  dayHint: { fontSize: 11, color: colors.muted, marginTop: 2 },
  dayNet: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "800",
  },
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.xs,
  },
  barLabel: {
    width: 68,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
  barTrack: {
    flex: 1,
    height: 8,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 4,
    overflow: "hidden",
    marginHorizontal: spacing.sm,
  },
  barFill: { height: "100%", borderRadius: 4 },
  barValue: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurface,
    width: 92,
    textAlign: "right",
  },
  driverCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  driverHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  driverAvatarText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 18,
  },
  driverNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  driverName: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  driverSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  topBadge: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  topBadgeText: {
    color: "#92400E",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  tripCountBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
    borderWidth: 1,
  },
  tripCountValue: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "800",
    color: colors.brand,
    lineHeight: 22,
  },
  tripCountLabel: {
    fontSize: 9,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },
  barFillBig: { height: "100%", borderRadius: 6 },
  driverBarTrack: {
    height: 10,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 6,
    overflow: "hidden",
    marginTop: spacing.md,
  },
  driverStatsGrid: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  hDiv: {
    width: 1,
    height: 30,
    backgroundColor: colors.divider,
  },
  statLabel: {
    fontSize: 10,
    color: colors.muted,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  statValue: {
    fontFamily: monoFont,
    fontWeight: "800",
  },
});
