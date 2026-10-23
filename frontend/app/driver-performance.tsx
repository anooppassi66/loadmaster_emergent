import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatCurrency, getDriverSummaries } from "../src/store";
import type { DriverSummary } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { pickAvatarColor } from "../src/CustomerCard";
import { useSyncedLoader } from "../src/sync";
import { DateField } from "../src/DateField";

export default function DriverPerformanceScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [rows, setRows] = useState<DriverSummary[]>([]);
  // Quick range presets — same shortcuts as the Trips date-range modal,
  // plus a Custom From/To window.
  type RangeKey = "all" | "today" | "thisWeek" | "lastWeek" | "month" | "custom";
  const [range, setRange] = useState<RangeKey>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState({ from: "", to: "" });

  /** DD-MM-YYYY → ISO timestamp bounds (inclusive day window). */
  const dmyBounds = useCallback(
    (dmy: string, endOfDay: boolean): string | undefined => {
      const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (!m) return undefined;
      return new Date(
        parseInt(m[3], 10),
        parseInt(m[2], 10) - 1,
        parseInt(m[1], 10),
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0,
      ).toISOString();
    },
    [],
  );

  const rangeWindow = useCallback((): { fromISO?: string; toISO?: string } => {
    const now = new Date();
    switch (range) {
      case "today": {
        const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        return { fromISO: from.toISOString(), toISO: now.toISOString() };
      }
      case "thisWeek": {
        const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        from.setDate(from.getDate() - ((now.getDay() + 6) % 7)); // Monday
        return { fromISO: from.toISOString(), toISO: now.toISOString() };
      }
      case "lastWeek": {
        const dow = (now.getDay() + 6) % 7;
        const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        from.setDate(from.getDate() - dow - 7);
        const to = new Date(from);
        to.setDate(from.getDate() + 6);
        to.setHours(23, 59, 59, 999);
        return { fromISO: from.toISOString(), toISO: to.toISOString() };
      }
      case "month": {
        const from = new Date(now.getFullYear(), now.getMonth(), 1);
        return { fromISO: from.toISOString(), toISO: now.toISOString() };
      }
      case "custom":
        return {
          fromISO: customFrom ? dmyBounds(customFrom, false) : undefined,
          toISO: customTo ? dmyBounds(customTo, true) : undefined,
        };
      default:
        return {};
    }
  }, [range, customFrom, customTo, dmyBounds]);

  const load = useCallback(async () => {
    const list = await getDriverSummaries(rangeWindow());
    // sort by revenue desc, then trip count
    list.sort(
      (a, b) => b.revenue - a.revenue || b.tripCount - a.tripCount,
    );
    setRows(list);
  }, [rangeWindow]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const totalRevenue = rows.reduce((s, d) => s + d.revenue, 0);
  const totalExpenses = rows.reduce((s, d) => s + d.expenses, 0);
  const totalProfit = totalRevenue - totalExpenses;
  const totalTrips = rows.reduce((s, d) => s + d.tripCount, 0);
  const maxRevenue = Math.max(...rows.map((r) => r.revenue), 1);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Driver Performance"
        subtitle="Trips, revenue & profit per driver"
        right={
          <Pressable
            testID="dp-add-btn"
            onPress={() => router.push("/add-driver")}
            style={styles.headerCta}
            hitSlop={8}
          >
            <Text style={styles.headerCtaText}>+ Driver</Text>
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
          <Text style={styles.summaryLabel}>Total Profit</Text>
          <Text
            testID="dp-total-profit"
            style={[
              styles.summaryValue,
              { color: totalProfit >= 0 ? colors.success : colors.error },
            ]}
          >
            {formatCurrency(Math.abs(totalProfit))}
          </Text>
          <Text style={styles.summaryHint}>
            {rows.length} {rows.length === 1 ? "driver" : "drivers"}  {totalTrips} trips
            {range !== "all"
              ? `  ${
                  range === "custom"
                    ? `${customFrom || "…"} → ${customTo || "…"}`
                    : (
                        {
                          today: "Today",
                          thisWeek: "This Week",
                          lastWeek: "Last Week",
                          month: "This Month",
                        } as Record<string, string>
                      )[range]
                }`
              : ""}
          </Text>
          <View style={styles.summaryRow}>
            <SummaryCell
              label="Revenue"
              value={formatCurrency(totalRevenue)}
              tint={colors.success}
              testID="dp-total-revenue"
            />
            <View style={styles.vDiv} />
            <SummaryCell
              label="Expenses"
              value={formatCurrency(totalExpenses)}
              tint={colors.error}
              testID="dp-total-expenses"
            />
          </View>
        </View>

        {/* Quick range chips — Today / This Week / Last Week / Month / All */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.rangeChipsRow}
          contentContainerStyle={styles.rangeChipsContent}
        >
          {(
            [
              ["all", "All Time"],
              ["today", "Today"],
              ["thisWeek", "This Week"],
              ["lastWeek", "Last Week"],
              ["month", "This Month"],
              ["custom", "Custom…"],
            ] as [RangeKey, string][]
          ).map(([key, label]) => (
            <Pressable
              key={key}
              testID={`dp-range-${key}`}
              onPress={() => {
                if (key === "custom") {
                  setCustomDraft({ from: customFrom, to: customTo });
                  setCustomOpen(true);
                } else {
                  setRange(key);
                }
              }}
              style={[
                styles.rangeChip,
                range === key && styles.rangeChipActive,
              ]}
            >
              <Text
                style={[
                  styles.rangeChipText,
                  range === key && styles.rangeChipTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {rows.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No drivers yet</Text>
            <Text style={styles.emptyText}>
              Add drivers to start tracking their trips and profits.
            </Text>
            <Pressable
              testID="dp-empty-add-driver"
              onPress={() => router.push("/add-driver")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>+ Add Driver</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg }}>
            {rows.map((d, idx) => {
              const net = d.revenue - d.expenses;
              const positive = net >= 0;
              const revenuePct = Math.min(100, (d.revenue / maxRevenue) * 100);
              const avatar = pickAvatarColor(d.driver.name || "?");
              return (
                <Pressable
                  key={d.driver.id}
                  testID={`dp-driver-${d.driver.id}`}
                  onPress={() => router.push(`/driver/${d.driver.id}`)}
                  style={({ pressed }) => [
                    styles.driverCard,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.driverHead}>
                    <View
                      style={[
                        styles.driverAvatar,
                        { backgroundColor: avatar.bg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.driverAvatarText,
                          { color: avatar.fg },
                        ]}
                      >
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

                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${revenuePct}%`,
                          backgroundColor: colors.success,
                        },
                      ]}
                    />
                  </View>

                  <View style={styles.statsGrid}>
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
        )}
      </ScrollView>

      {/* Custom range modal — mirrors the Trips page date-range modal. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={customOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomOpen(false)}
      >
        <Pressable
          style={styles.customBackdrop}
          onPress={() => setCustomOpen(false)}
        />
        <View style={styles.customCard} testID="dp-custom-range-modal">
          <Text style={styles.customTitle}>Custom Date Range</Text>
          <DateField
            testID="dp-range-from"
            label="From"
            value={customDraft.from}
            onChange={(v) => setCustomDraft((d) => ({ ...d, from: v }))}
          />
          <View style={{ height: spacing.md }} />
          <DateField
            testID="dp-range-to"
            label="To"
            value={customDraft.to}
            onChange={(v) => setCustomDraft((d) => ({ ...d, to: v }))}
          />
          <View style={styles.customActions}>
            <Pressable
              testID="dp-range-cancel"
              onPress={() => setCustomOpen(false)}
              style={({ pressed }) => [
                styles.customBtnGhost,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.customBtnGhostText}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="dp-range-apply"
              onPress={() => {
                setCustomFrom(customDraft.from.trim());
                setCustomTo(customDraft.to.trim());
                setRange("custom");
                setCustomOpen(false);
              }}
              style={({ pressed }) => [
                styles.customBtnPrimary,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.customBtnPrimaryText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SummaryCell({
  label,
  value,
  tint,
  testID,
}: {
  label: string;
  value: string;
  tint: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.summaryCellLabel}>{label}</Text>
      <Text
        testID={testID}
        style={[styles.summaryCellValue, { color: tint }]}
        numberOfLines={1}
      >
        {value}
      </Text>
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

const styles = StyleSheet.create({
  headerCta: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  headerCtaText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  summary: {
    margin: spacing.lg,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  summaryLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  summaryValue: {
    fontFamily: monoFont,
    fontSize: 30,
    fontWeight: "900",
    marginTop: 4,
  },
  summaryHint: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
  },
  rangeChipsRow: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  rangeChipsContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
  },
  rangeChip: {
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  rangeChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  rangeChipText: {
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
    fontSize: 12,
  },
  rangeChipTextActive: {
    color: colors.onBrand,
  },
  customBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
  },
  customCard: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    top: "25%",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  customTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: spacing.md,
  },
  customActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  customBtnGhost: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  customBtnGhostText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
  },
  customBtnPrimary: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
  },
  customBtnPrimaryText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  summaryRow: {
    marginTop: spacing.lg,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  vDiv: {
    width: 1,
    height: 34,
    backgroundColor: colors.divider,
  },
  summaryCellLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  summaryCellValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 4,
    textAlign: "center",
  },
  emptyCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xl,
    alignItems: "center",
  },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  emptyText: {
    color: colors.muted,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    textAlign: "center",
  },
  emptyCta: {
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
  driverCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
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
    alignItems: "center",
    justifyContent: "center",
  },
  driverAvatarText: {
    fontWeight: "900",
    fontSize: 20,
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
  barTrack: {
    height: 10,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 6,
    overflow: "hidden",
    marginTop: spacing.md,
  },
  barFill: { height: "100%", borderRadius: 6 },
  statsGrid: {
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
