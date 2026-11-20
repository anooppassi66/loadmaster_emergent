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
import { useSafeAreaInsets } from "../src/safeArea";
import { getDriverSummaries } from "../src/store";
import Ionicons from "@react-native-vector-icons/ionicons";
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
  type SortKey = "profit" | "trips" | "revenue";
  const [sortBy, setSortBy] = useState<SortKey>("profit");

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
    setRows(await getDriverSummaries(rangeWindow()));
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
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
  const sorted = [...rows].sort((a, b) => {
    const pa = a.revenue - a.expenses;
    const pb = b.revenue - b.expenses;
    if (sortBy === "trips") return b.tripCount - a.tripCount || pb - pa;
    if (sortBy === "revenue") return b.revenue - a.revenue || pb - pa;
    return pb - pa || b.tripCount - a.tripCount;
  });
  // "Top" = highest profit, regardless of the chosen sort.
  const topId = rows.reduce<DriverSummary | null>(
    (best, d) =>
      d.tripCount > 0 && (!best || d.revenue - d.expenses > best.revenue - best.expenses) ? d : best,
    null,
  )?.driver.id;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Driver Performance"
        subtitle="Profit per driver"
        right={
          <Pressable
            testID="dp-add-btn"
            onPress={() => router.push("/add-driver")}
            style={styles.headerCta}
            hitSlop={8}
            accessibilityLabel="Add driver"
          >
            <Ionicons name="add" size={16} color="#fff" />
            <Text style={styles.headerCtaText}>Driver</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        {/* Range first — it drives the summary AND the list below. */}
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
              ["custom", range === "custom" && (customFrom || customTo) ? `${customFrom || "…"} → ${customTo || "…"}` : "Custom"],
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
              style={[styles.rangeChip, range === key && styles.rangeChipActive]}
            >
              {key === "custom" ? (
                <Ionicons
                  name="calendar-outline"
                  size={13}
                  color={range === key ? colors.onBrand : colors.onSurfaceSecondary}
                />
              ) : null}
              <Text style={[styles.rangeChipText, range === key && styles.rangeChipTextActive]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <View style={styles.summary}>
          <View style={styles.summaryTop}>
            <Text style={styles.summaryLabel}>Total profit</Text>
            <Text style={styles.summaryCount}>
              {rows.length} {rows.length === 1 ? "driver" : "drivers"} · {totalTrips}{" "}
              {totalTrips === 1 ? "trip" : "trips"}
            </Text>
          </View>
          <View style={styles.summaryValueRow}>
            <Text
              testID="dp-total-profit"
              style={[styles.summaryValue, totalProfit < 0 && { color: colors.error }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {totalProfit < 0 ? "− " : ""}
              {rs(Math.abs(totalProfit))}
            </Text>
            {totalRevenue > 0 ? (
              <View style={[styles.marginPill, totalProfit < 0 && { backgroundColor: colors.errorBg }]} testID="dp-total-margin">
                <Ionicons
                  name={totalProfit < 0 ? "trending-down" : "trending-up"}
                  size={13}
                  color={totalProfit < 0 ? colors.error : colors.success}
                />
                <Text style={[styles.marginPillText, totalProfit < 0 && { color: colors.error }]}>
                  {pct(totalProfit, totalRevenue)}%
                </Text>
              </View>
            ) : null}
          </View>
          <View style={styles.summaryTiles}>
            <View style={styles.summaryTile}>
              <Text style={styles.tileLabel}>Revenue</Text>
              <Text testID="dp-total-revenue" style={styles.tileValue} numberOfLines={1}>
                {rs(totalRevenue)}
              </Text>
            </View>
            <View style={styles.summaryTile}>
              <Text style={styles.tileLabel}>Costs</Text>
              <Text testID="dp-total-expenses" style={styles.tileValue} numberOfLines={1}>
                {rs(totalExpenses)}
              </Text>
            </View>
          </View>
        </View>

        {rows.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="people-outline" size={28} color={colors.muted} />
            <Text style={styles.emptyTitle}>No drivers yet</Text>
            <Text style={styles.emptyText}>Add drivers to start tracking their trips and profits.</Text>
            <Pressable testID="dp-empty-add-driver" onPress={() => router.push("/add-driver")} style={styles.emptyCta}>
              <Text style={styles.emptyCtaText}>Add Driver</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.lg }}>
            <View style={styles.sortRow}>
              <Text style={styles.sortLabel}>Sort by</Text>
              {(
                [
                  ["profit", "Profit"],
                  ["trips", "Trips"],
                  ["revenue", "Revenue"],
                ] as [SortKey, string][]
              ).map(([k, label]) => (
                <Pressable
                  key={k}
                  testID={`dp-sort-${k}`}
                  onPress={() => setSortBy(k)}
                  hitSlop={6}
                  style={[styles.sortChip, sortBy === k && styles.sortChipActive]}
                >
                  <Text style={[styles.sortChipText, sortBy === k && styles.sortChipTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.listCard}>
              {sorted.map((d, idx) => {
                const net = d.revenue - d.expenses;
                const share = totalProfit > 0 && net > 0 ? pct(net, totalProfit) : 0;
                const avatar = pickAvatarColor(d.driver.name || "?");
                return (
                  <Pressable
                    key={d.driver.id}
                    testID={`dp-driver-${d.driver.id}`}
                    onPress={() => router.push(`/driver/${d.driver.id}`)}
                    style={({ pressed }) => [
                      styles.driverRow,
                      idx > 0 && styles.driverRowDivider,
                      pressed && { backgroundColor: colors.surfaceSecondary },
                    ]}
                  >
                    <View style={styles.driverTop}>
                      <View style={[styles.driverAvatar, { backgroundColor: avatar.bg }]}>
                        <Text style={[styles.driverAvatarText, { color: avatar.fg }]}>
                          {d.driver.name.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.driverNameRow}>
                          <Text style={styles.driverName} numberOfLines={1}>{d.driver.name}</Text>
                          {d.driver.id === topId ? (
                            <View style={styles.topBadge} testID={`dp-top-${d.driver.id}`}>
                              <Ionicons name="trophy-outline" size={11} color={colors.warningStrong} />
                              <Text style={styles.topBadgeText}>Top</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.driverSub} numberOfLines={1}>
                          {d.tripCount} {d.tripCount === 1 ? "trip" : "trips"}
                        </Text>
                      </View>
                      <View style={styles.driverRight}>
                        <Text
                          testID={`dp-profit-${d.driver.id}`}
                          style={[styles.driverProfit, net < 0 && { color: colors.error }]}
                          numberOfLines={1}
                        >
                          {net < 0 ? "− " : ""}
                          {rs(Math.abs(net))}
                        </Text>
                        <Text style={[styles.driverMargin, net < 0 && { color: colors.error }]}>
                          {d.revenue > 0 ? `${pct(net, d.revenue)}% margin` : net < 0 ? "Loss" : "No revenue"}
                        </Text>
                      </View>
                    </View>
                    {totalProfit > 0 && net > 0 ? (
                      <View style={styles.shareRow}>
                        <View style={styles.barTrack}>
                          <View style={[styles.barFill, { width: `${share}%` }]} />
                        </View>
                        <Text style={styles.shareText}>{share}% of profit</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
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

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

const styles = StyleSheet.create({
  headerCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  headerCtaText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  rangeChipsRow: { flexGrow: 0, marginTop: spacing.md },
  rangeChipsContent: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  rangeChip: {
    flexDirection: "row",
    gap: 4,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  rangeChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  rangeChipText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 13 },
  rangeChipTextActive: { color: colors.onBrand },
  summary: {
    margin: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  summaryTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryLabel: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  summaryCount: { color: colors.muted, fontSize: 12, fontWeight: "500" },
  summaryTiles: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  summaryTile: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  tileLabel: { fontSize: 12, fontWeight: "500", color: colors.muted },
  tileValue: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  summaryValueRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 2 },
  summaryValue: {
    flexShrink: 1,
    fontFamily: monoFont,
    fontSize: 28,
    fontWeight: "800",
    color: colors.onSurface,
  },
  marginPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.successBg,
  },
  marginPillText: { fontSize: 12, fontWeight: "700", color: colors.success },
  sortRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: spacing.sm },
  sortLabel: { fontSize: 12, fontWeight: "600", color: colors.muted, marginRight: 2 },
  sortChip: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    justifyContent: "center",
  },
  sortChipActive: { backgroundColor: colors.brandTertiary },
  sortChipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  sortChipTextActive: { color: colors.brandPrimary, fontWeight: "700" },
  listCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  driverRow: { paddingHorizontal: spacing.md, paddingVertical: 12 },
  driverRowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  driverTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  driverAvatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  driverAvatarText: { fontWeight: "800", fontSize: 17 },
  driverNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  driverName: { flexShrink: 1, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  driverSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  topBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.warningBg,
  },
  topBadgeText: { color: colors.warningStrong, fontSize: 11, fontWeight: "700" },
  driverRight: { alignItems: "flex-end", maxWidth: "40%" },
  driverProfit: { fontFamily: monoFont, fontSize: 15, fontWeight: "800", color: colors.onSurface },
  driverMargin: { fontSize: 11, fontWeight: "600", color: colors.success, marginTop: 2 },
  shareRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 10, paddingLeft: 52 },
  barTrack: { flex: 1, height: 4, backgroundColor: colors.surfaceTertiary, borderRadius: 2, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 2, backgroundColor: colors.brandPrimary },
  shareText: { fontSize: 11, fontWeight: "600", color: colors.muted, minWidth: 72, textAlign: "right" },
  emptyCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.xl,
    alignItems: "center",
    gap: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  emptyText: { color: colors.muted, marginBottom: spacing.md, textAlign: "center" },
  emptyCta: { height: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.brand },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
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
});
