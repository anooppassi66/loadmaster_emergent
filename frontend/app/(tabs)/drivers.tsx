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
import { getDriverSummaries, listAttendance } from "../../src/store";
import type { DriverSummary } from "../../src/store";
import type { Attendance } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";
import { PrimaryFab, useFabCollapse } from "../../src/PrimaryFab";
import { Modal } from "../../src/AppModal";
import { DateField } from "../../src/DateField";
import { pickAvatarColor } from "../../src/CustomerCard";

type RangeKey = "all" | "today" | "thisWeek" | "lastWeek" | "month" | "custom";
type SortKey = "profit" | "trips" | "revenue" | "name";

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** DD-MM-YYYY → ISO bound (inclusive day window). */
function dmyBound(dmy: string, endOfDay: boolean): string | undefined {
  const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return undefined;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  if (endOfDay) d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

function rangeWindow(range: RangeKey, from: string, to: string): { fromISO?: string; toISO?: string } {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (now.getDay() + 6) % 7; // Monday = 0
  switch (range) {
    case "today":
      return { fromISO: startToday.toISOString(), toISO: now.toISOString() };
    case "thisWeek": {
      const f = new Date(startToday);
      f.setDate(f.getDate() - dow);
      return { fromISO: f.toISOString(), toISO: now.toISOString() };
    }
    case "lastWeek": {
      const f = new Date(startToday);
      f.setDate(f.getDate() - dow - 7);
      const t = new Date(f);
      t.setDate(f.getDate() + 6);
      t.setHours(23, 59, 59, 999);
      return { fromISO: f.toISOString(), toISO: t.toISOString() };
    }
    case "month":
      return { fromISO: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), toISO: now.toISOString() };
    case "custom":
      return {
        fromISO: from ? dmyBound(from, false) : undefined,
        toISO: to ? dmyBound(to, true) : undefined,
      };
    default:
      return {};
  }
}

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

export default function DriversScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [rows, setRows] = useState<DriverSummary[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const fab = useFabCollapse();

  const [range, setRange] = useState<RangeKey>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState({ from: "", to: "" });
  const [sortBy, setSortBy] = useState<SortKey>(isSupervisor ? "name" : "profit");

  const load = useCallback(async () => {
    const [s, a] = await Promise.all([
      getDriverSummaries(rangeWindow(range, customFrom, customTo)),
      listAttendance(),
    ]);
    setRows(s);
    setAttendance(a);
    setFirstLoadDone(true);
  }, [range, customFrom, customTo]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const today = todayKey();
  const todayAtt = useMemo(() => attendance.filter((a) => a.date === today), [attendance, today]);
  const statusOf = (id: string) => todayAtt.find((a) => a.driverId === id)?.status;
  const present = todayAtt.filter((a) => a.status === "present").length;
  const absent = todayAtt.filter((a) => a.status === "absent").length;
  const half = todayAtt.filter((a) => a.status === "half").length;
  const notMarked = Math.max(0, rows.length - todayAtt.length);

  const totalRevenue = rows.reduce((s, d) => s + d.revenue, 0);
  const totalExpenses = rows.reduce((s, d) => s + d.expenses, 0);
  const totalProfit = totalRevenue - totalExpenses;
  const totalTrips = rows.reduce((s, d) => s + d.tripCount, 0);

  const sorted = useMemo(() => {
    const net = (d: DriverSummary) => d.revenue - d.expenses;
    return [...rows].sort((a, b) => {
      if (sortBy === "name") return (a.driver.name || "").localeCompare(b.driver.name || "");
      if (sortBy === "trips") return b.tripCount - a.tripCount || net(b) - net(a);
      if (sortBy === "revenue") return b.revenue - a.revenue || net(b) - net(a);
      return net(b) - net(a) || b.tripCount - a.tripCount;
    });
  }, [rows, sortBy]);

  const topId = useMemo(
    () =>
      rows.reduce<DriverSummary | null>(
        (best, d) =>
          d.tripCount > 0 && d.revenue - d.expenses > 0 &&
          (!best || d.revenue - d.expenses > best.revenue - best.expenses)
            ? d
            : best,
        null,
      )?.driver.id,
    [rows],
  );

  const rangeChips: [RangeKey, string][] = [
    ["month", "This Month"],
    ["today", "Today"],
    ["thisWeek", "This Week"],
    ["lastWeek", "Last Week"],
    ["all", "All Time"],
    ["custom", range === "custom" && (customFrom || customTo) ? `${customFrom || "…"} → ${customTo || "…"}` : "Custom"],
  ];
  const sortChips: [SortKey, string][] = isSupervisor
    ? [["name", "Name"], ["trips", "Trips"]]
    : [["profit", "Profit"], ["trips", "Trips"], ["revenue", "Revenue"], ["name", "Name"]];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Drivers" />

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Today's attendance — one compact card with a single action. */}
        <Pressable
          testID="drivers-mark-attendance"
          onPress={() => router.push("/attendance")}
          style={({ pressed }) => [styles.card, styles.attCard, pressed && { opacity: 0.9 }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.cardLabel}>{"Today's attendance"}</Text>
            <View style={styles.attStats}>
              {(
                [
                  ["Present", present, colors.success],
                  ["Absent", absent, colors.error],
                  ["Half", half, colors.warningStrong],
                ] as const
              ).map(([label, value, tint]) => (
                <View key={label} style={styles.attStat} testID={`drivers-stat-${label.toLowerCase()}`}>
                  <Text style={styles.attValue}>{value}</Text>
                  <View style={[styles.dot, { backgroundColor: tint }]} />
                  <Text style={styles.attLabel}>{label}</Text>
                </View>
              ))}
            </View>
            {rows.length > 0 && notMarked > 0 ? (
              <Text style={styles.notMarked} testID="drivers-not-marked-note">
                {notMarked} not marked yet
              </Text>
            ) : null}
          </View>
          <View style={styles.markBtn}>
            <Ionicons name="calendar-outline" size={15} color={colors.brand} />
            <Text style={styles.markBtnText}>Mark</Text>
          </View>
        </Pressable>

        {/* Performance — hidden from Supervisors (revenue/profit). */}
        {!isSupervisor ? (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipsRow}
              contentContainerStyle={styles.chipsContent}
            >
              {rangeChips.map(([key, label]) => {
                const active = range === key;
                return (
                  <Pressable
                    key={key}
                    testID={`drivers-range-${key}`}
                    onPress={() => {
                      if (key === "custom") {
                        setCustomDraft({ from: customFrom, to: customTo });
                        setCustomOpen(true);
                      } else setRange(key);
                    }}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    {key === "custom" ? (
                      <Ionicons name="calendar-outline" size={13} color={active ? colors.onBrand : colors.onSurfaceSecondary} />
                    ) : null}
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.card, styles.summary]} testID="drivers-summary">
              <View style={styles.summaryTop}>
                <Text style={styles.cardLabel}>Total profit</Text>
                <Text style={styles.summaryCount}>
                  {totalTrips} {totalTrips === 1 ? "trip" : "trips"}
                </Text>
              </View>
              <View style={styles.summaryValueRow}>
                <Text
                  testID="drivers-total-profit"
                  style={[styles.summaryValue, totalProfit < 0 && { color: colors.error }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {totalProfit < 0 ? "− " : ""}
                  {rs(Math.abs(totalProfit))}
                </Text>
                {totalRevenue > 0 ? (
                  <Text style={[styles.marginText, totalProfit < 0 && { color: colors.error }]}>
                    {pct(totalProfit, totalRevenue)}% margin
                  </Text>
                ) : null}
              </View>
              <View style={styles.tiles}>
                <View style={styles.tile}>
                  <Text style={styles.tileLabel}>Revenue</Text>
                  <Text testID="drivers-total-revenue" style={styles.tileValue} numberOfLines={1}>
                    {rs(totalRevenue)}
                  </Text>
                </View>
                <View style={styles.tile}>
                  <Text style={styles.tileLabel}>Costs</Text>
                  <Text testID="drivers-total-expenses" style={styles.tileValue} numberOfLines={1}>
                    {rs(totalExpenses)}
                  </Text>
                </View>
              </View>
            </View>
          </>
        ) : null}

        <View style={styles.listHeader}>
          <Text style={styles.sectionTitle}>
            All Drivers{rows.length ? ` (${rows.length})` : ""}
          </Text>
        </View>
        {rows.length > 1 ? (
          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>Sort</Text>
            {sortChips.map(([k, label]) => (
              <Pressable
                key={k}
                testID={`drivers-sort-${k}`}
                onPress={() => setSortBy(k)}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                style={[styles.sortChip, sortBy === k && styles.sortChipActive]}
              >
                <Text style={[styles.sortChipText, sortBy === k && styles.sortChipTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {!firstLoadDone && rows.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : rows.length === 0 ? (
          <View style={styles.empty}>
            <MaterialCommunityIcons name="account-hard-hat-outline" size={44} color={colors.muted} />
            <Text style={styles.emptyTitle}>No drivers added yet</Text>
            <Text style={styles.emptyText}>Add your first driver to start tracking attendance and trips.</Text>
            {!isSupervisor ? (
              <Pressable testID="drivers-empty-add" onPress={() => router.push("/add-driver")} style={styles.emptyCta}>
                <Text style={styles.emptyCtaText}>Add Driver</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.listCard}>
            {sorted.map((d, idx) => (
              <DriverRow
                key={d.driver.id}
                d={d}
                first={idx === 0}
                status={statusOf(d.driver.id)}
                isTop={d.driver.id === topId}
                showMoney={!isSupervisor}
                onPress={() => router.push(`/driver/${d.driver.id}`)}
                onMark={() => router.push("/attendance")}
              />
            ))}
          </View>
        )}
      </ScrollView>

      {!isSupervisor ? (
        <PrimaryFab
          testID="drivers-add-btn"
          label="Add Driver"
          onPress={() => router.push("/add-driver")}
          collapsed={fab.collapsed}
          onTabs
        />
      ) : null}

      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={customOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setCustomOpen(false)} />
        <View style={styles.modalCard} testID="drivers-custom-range-modal">
          <Text style={styles.modalTitle}>Custom Date Range</Text>
          <DateField
            testID="drivers-range-from"
            label="From"
            value={customDraft.from}
            onChange={(v) => setCustomDraft((x) => ({ ...x, from: v }))}
          />
          <View style={{ height: spacing.md }} />
          <DateField
            testID="drivers-range-to"
            label="To"
            value={customDraft.to}
            onChange={(v) => setCustomDraft((x) => ({ ...x, to: v }))}
          />
          <View style={styles.modalActions}>
            <Pressable testID="drivers-range-cancel" onPress={() => setCustomOpen(false)} style={styles.btnGhost}>
              <Text style={styles.btnGhostText}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="drivers-range-apply"
              onPress={() => {
                setCustomFrom(customDraft.from.trim());
                setCustomTo(customDraft.to.trim());
                setRange("custom");
                setCustomOpen(false);
              }}
              style={styles.btnPrimary}
            >
              <Text style={styles.btnPrimaryText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  present: { bg: colors.successBg, fg: colors.success },
  absent: { bg: colors.errorBg, fg: colors.error },
  half: { bg: colors.warningBg, fg: colors.warningStrong },
};

/** Two-line driver row: name + profit, then phone · trips · today status. */
function DriverRow({
  d,
  first,
  status,
  isTop,
  showMoney,
  onPress,
  onMark,
}: {
  d: DriverSummary;
  first: boolean;
  status?: string;
  isTop: boolean;
  showMoney: boolean;
  onPress: () => void;
  onMark: () => void;
}) {
  const { driver } = d;
  const net = d.revenue - d.expenses;
  const avatar = pickAvatarColor(driver.name || "?");
  const st = status ? STATUS_STYLE[status] : undefined;
  return (
    <Pressable
      testID={`drivers-row-${driver.id}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        !first && styles.rowDivider,
        pressed && { backgroundColor: colors.surfaceSecondary },
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
        <Text style={[styles.avatarText, { color: avatar.fg }]}>
          {(driver.name || "?").trim().charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.line}>
          <View style={styles.nameWrap}>
            <Text style={styles.name} numberOfLines={1}>{driver.name}</Text>
            {isTop && showMoney ? (
              <Ionicons testID={`drivers-top-${driver.id}`} name="trophy-outline" size={13} color={colors.warningStrong} />
            ) : null}
            {driver.disabled ? (
              <View style={styles.disabledPill} testID={`driver-disabled-${driver.id}`}>
                <Text style={styles.disabledPillText}>Disabled</Text>
              </View>
            ) : null}
          </View>
          {showMoney ? (
            <Text
              testID={`drivers-profit-${driver.id}`}
              style={[styles.profit, net < 0 && { color: colors.error }]}
              numberOfLines={1}
            >
              {net < 0 ? "− " : ""}
              {rs(Math.abs(net))}
            </Text>
          ) : null}
        </View>
        <View style={[styles.line, { marginTop: 4 }]}>
          <Text style={styles.meta} numberOfLines={1}>
            {driver.phone || "No phone"} · {d.tripCount} {d.tripCount === 1 ? "trip" : "trips"}
          </Text>
          {st ? (
            <View style={[styles.statusChip, { backgroundColor: st.bg }]}>
              <Text style={[styles.statusChipText, { color: st.fg }]}>
                {status === "half" ? "Half day" : status!.charAt(0).toUpperCase() + status!.slice(1)}
              </Text>
            </View>
          ) : (
            <Pressable
              testID={`drivers-mark-today-${driver.id}`}
              onPress={onMark}
              hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
              style={[styles.statusChip, styles.markChip]}
            >
              <Text style={[styles.statusChipText, { color: colors.onSurfaceSecondary }]}>Mark today</Text>
            </Pressable>
          )}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  cardLabel: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  attCard: { marginTop: spacing.lg, flexDirection: "row", alignItems: "center", gap: spacing.md },
  attStats: { flexDirection: "row", gap: spacing.lg, marginTop: 6 },
  attStat: { flexDirection: "row", alignItems: "center", gap: 5 },
  attValue: { fontFamily: monoFont, fontSize: 18, fontWeight: "800", color: colors.onSurface },
  dot: { width: 6, height: 6, borderRadius: 3 },
  attLabel: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  notMarked: { fontSize: 12, fontWeight: "600", color: colors.muted, marginTop: 6 },
  markBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand,
    backgroundColor: colors.surface,
  },
  markBtnText: { color: colors.brand, fontWeight: "700", fontSize: 13 },
  chipsRow: { flexGrow: 0, marginTop: spacing.lg },
  chipsContent: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  chip: {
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
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 13 },
  chipTextActive: { color: colors.onBrand },
  summary: { marginTop: spacing.md },
  summaryTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryCount: { color: colors.muted, fontSize: 12, fontWeight: "500" },
  summaryValueRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, marginTop: 2 },
  summaryValue: { flexShrink: 1, fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.onSurface },
  marginText: { fontSize: 12, fontWeight: "700", color: colors.success },
  tiles: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  tile: { flex: 1, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  tileLabel: { fontSize: 12, fontWeight: "500", color: colors.muted },
  tileValue: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  listHeader: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  sortRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  sortLabel: { fontSize: 12, fontWeight: "600", color: colors.muted, marginRight: 2 },
  sortChip: { height: 30, paddingHorizontal: 10, borderRadius: radius.pill, justifyContent: "center" },
  sortChipActive: { backgroundColor: colors.brandTertiary },
  sortChipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  sortChipTextActive: { color: colors.brandPrimary, fontWeight: "700" },
  listCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: spacing.md, paddingVertical: 12, minHeight: 64 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  avatarText: { fontWeight: "800", fontSize: 16 },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  nameWrap: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  profit: { fontFamily: monoFont, fontSize: 14, fontWeight: "800", color: colors.onSurface },
  meta: { flexShrink: 1, fontSize: 12, color: colors.muted, fontWeight: "500" },
  statusChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  markChip: { backgroundColor: colors.surfaceTertiary },
  statusChipText: { fontSize: 11, fontWeight: "700" },
  disabledPill: { backgroundColor: colors.errorBg, borderRadius: radius.pill, paddingHorizontal: 6, paddingVertical: 1 },
  disabledPillText: { fontSize: 10, fontWeight: "800", color: colors.error },
  empty: { padding: spacing.xl, alignItems: "center", marginTop: spacing.md },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface, marginTop: spacing.md },
  emptyText: { color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 4, marginBottom: spacing.lg, lineHeight: 20 },
  emptyCta: { height: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.brand },
  emptyCtaText: { color: colors.onBrand, fontWeight: "800" },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  modalCard: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    top: "25%",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    elevation: 8,
  },
  modalTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.md },
  modalActions: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, marginTop: spacing.lg },
  btnGhost: { height: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  btnGhostText: { fontSize: 14, fontWeight: "700", color: colors.onSurfaceSecondary },
  btnPrimary: { height: 44, justifyContent: "center", paddingHorizontal: spacing.lg, borderRadius: radius.md, backgroundColor: colors.brand },
  btnPrimaryText: { fontSize: 14, fontWeight: "800", color: colors.onBrand },
});
