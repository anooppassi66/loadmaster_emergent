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
import { ActionSheet } from "../../src/ActionSheet";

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** DD-MM-YYYY → "1 Oct 26" for compact range labels. */
function shortDmy(dmy: string): string {
  const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m ? `${+m[1]} ${MONTHS[+m[2] - 1]} ${m[3].slice(2)}` : dmy;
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
  const notMarked = rows.filter((r) => !r.driver.disabled && !statusOf(r.driver.id)).length;

  const totalRevenue = rows.reduce((s, d) => s + d.revenue, 0);
  const totalExpenses = rows.reduce((s, d) => s + d.expenses, 0);
  const totalProfit = totalRevenue - totalExpenses;
  const totalTrips = rows.reduce((s, d) => s + d.tripCount, 0);

  const sorted = useMemo(() => {
    const net = (d: DriverSummary) => d.revenue - d.expenses;
    return [...rows].sort((a, b) => {
      if (!!a.driver.disabled !== !!b.driver.disabled) return a.driver.disabled ? 1 : -1;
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

  const rangeLabels: Record<RangeKey, string> = {
    month: "This Month",
    today: "Today",
    thisWeek: "This Week",
    lastWeek: "Last Week",
    all: "All Time",
    custom: "Custom",
  };
  const rangeLabel =
    range === "custom" && (customFrom || customTo)
      ? `${shortDmy(customFrom) || "…"} – ${shortDmy(customTo) || "…"}`
      : rangeLabels[range];
  const sortLabels: Record<SortKey, string> = { profit: "Profit", trips: "Trips", revenue: "Revenue", name: "Name" };
  const sortKeys: SortKey[] = isSupervisor ? ["name", "trips"] : ["profit", "trips", "revenue", "name"];
  const [periodOpen, setPeriodOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [rangeError, setRangeError] = useState("");

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Drivers" />

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 140 }}
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Today's attendance — one slim line + Mark link. */}
        <Pressable
          testID="drivers-mark-attendance"
          onPress={() => router.push("/attendance")}
          style={({ pressed }) => [styles.card, styles.attCard, pressed && { opacity: 0.9 }]}
        >
          <Text style={styles.attLine} numberOfLines={2}>
            <Text style={styles.attLead}>{"Today  "}</Text>
            {(
              [
                ["Present", present],
                ["Absent", absent],
                ["Half", half],
              ] as const
            ).map(([label, value], i) => (
              <Text key={label} testID={`drivers-stat-${label.toLowerCase()}`}>
                {i > 0 ? " · " : ""}
                <Text style={styles.attValue}>{value}</Text>{"\u00A0"}{label}
              </Text>
            ))}
            {rows.length > 0 && notMarked > 0 ? (
              <Text testID="drivers-not-marked-note">
                {" · "}
                <Text style={styles.attValue}>{notMarked}</Text>{"\u00A0Not\u00A0marked"}
              </Text>
            ) : null}
          </Text>
          <Text style={styles.markLink}>Mark</Text>
        </Pressable>

        {/* Performance — hidden from Supervisors (revenue/profit). */}
        {!isSupervisor ? (
          <View style={[styles.card, styles.summary]} testID="drivers-summary">
            <View style={styles.summaryTop}>
              <Text style={styles.cardLabel}>Total profit</Text>
              <Pressable
                testID="drivers-period-btn"
                onPress={() => setPeriodOpen(true)}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                style={styles.dropBtn}
              >
                <Text style={styles.dropText} numberOfLines={1}>{rangeLabel}</Text>
                <Ionicons name="chevron-down" size={14} color={colors.onSurfaceSecondary} />
              </Pressable>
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
            <Text style={styles.summaryLine} numberOfLines={1}>
              Revenue <Text testID="drivers-total-revenue" style={styles.summaryNum}>{rs(totalRevenue)}</Text>
              {"  ·  "}Costs <Text testID="drivers-total-expenses" style={styles.summaryNum}>{rs(totalExpenses)}</Text>
              {"  ·  "}<Text style={styles.summaryNum}>{totalTrips}</Text> {totalTrips === 1 ? "trip" : "trips"}
            </Text>
          </View>
        ) : null}

        <View style={styles.listHeader}>
          <Text style={styles.sectionTitle}>
            All Drivers{rows.length ? ` (${rows.length})` : ""}
          </Text>
          {rows.length > 1 ? (
            <Pressable
              testID="drivers-sort-btn"
              onPress={() => setSortOpen(true)}
              hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              style={styles.dropBtn}
            >
              <Text style={styles.dropText}>Sort: {sortLabels[sortBy]}</Text>
              <Ionicons name="chevron-down" size={14} color={colors.onSurfaceSecondary} />
            </Pressable>
          ) : null}
        </View>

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

      <ActionSheet
        testID="drivers-period-sheet"
        visible={periodOpen}
        onClose={() => setPeriodOpen(false)}
        title="Period"
        actions={(Object.keys(rangeLabels) as RangeKey[]).map((k) => ({
          key: k,
          label: rangeLabels[k],
          ionicon: range === k ? "checkmark-circle" : k === "custom" ? "calendar-outline" : "ellipse-outline",
          testID: `drivers-range-${k}`,
          onPress: () => {
            setPeriodOpen(false);
            if (k === "custom") {
              setCustomDraft({ from: customFrom, to: customTo });
              setRangeError("");
              setCustomOpen(true);
            } else setRange(k);
          },
        }))}
      />
      <ActionSheet
        testID="drivers-sort-sheet"
        visible={sortOpen}
        onClose={() => setSortOpen(false)}
        title="Sort by"
        actions={sortKeys.map((k) => ({
          key: k,
          label: sortLabels[k],
          ionicon: sortBy === k ? "checkmark-circle" : "ellipse-outline",
          testID: `drivers-sort-${k}`,
          onPress: () => {
            setSortOpen(false);
            setSortBy(k);
          },
        }))}
      />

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
            onChange={(v) => { setRangeError(""); setCustomDraft((x) => ({ ...x, from: v })); }}
          />
          <View style={{ height: spacing.md }} />
          <DateField
            testID="drivers-range-to"
            label="To"
            value={customDraft.to}
            onChange={(v) => { setRangeError(""); setCustomDraft((x) => ({ ...x, to: v })); }}
          />
          {rangeError ? (
            <Text testID="drivers-range-error" style={styles.rangeError}>{rangeError}</Text>
          ) : null}
          <View style={styles.modalActions}>
            <Pressable testID="drivers-range-cancel" onPress={() => setCustomOpen(false)} style={styles.btnGhost}>
              <Text style={styles.btnGhostText}>Cancel</Text>
            </Pressable>
            <Pressable
              testID="drivers-range-apply"
              onPress={() => {
                const f = dmyBound(customDraft.from.trim(), false);
                const t = dmyBound(customDraft.to.trim(), true);
                if (f && t && f > t) {
                  setRangeError("From date must be before To date");
                  return;
                }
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

const STATUS_STYLE: Record<string, string> = {
  present: colors.success,
  absent: colors.error,
  half: colors.warningStrong,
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
        driver.disabled && { opacity: 0.55 },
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
              {d.tripCount === 0 && d.expenses === 0 ? "—" : `${net < 0 ? "− " : ""}${rs(Math.abs(net))}`}
            </Text>
          ) : null}
        </View>
        <View style={[styles.line, { marginTop: 4 }]}>
          <Text style={styles.meta} numberOfLines={1}>
            {driver.phone || "No phone"} · {d.tripCount} {d.tripCount === 1 ? "trip" : "trips"}
          </Text>
          {st ? (
            <View style={styles.statusWrap}>
              <View style={[styles.statusDot, { backgroundColor: st }]} />
              <Text style={styles.statusText}>
                {status === "half" ? "Half day" : status!.charAt(0).toUpperCase() + status!.slice(1)}
              </Text>
            </View>
          ) : driver.disabled ? null : (
            <Pressable
              testID={`drivers-mark-today-${driver.id}`}
              onPress={onMark}
              hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
            >
              <Text style={styles.markToday}>Mark today</Text>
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
  attCard: { marginTop: spacing.lg, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 12 },
  attLine: { flex: 1, fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "500", lineHeight: 20 },
  attLead: { fontWeight: "700", color: colors.onSurface },
  markLink: { fontSize: 14, fontWeight: "700", color: colors.brandPrimary },
  dropBtn: { flexDirection: "row", alignItems: "center", gap: 4, height: 32, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, maxWidth: "60%" },
  dropText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary, flexShrink: 1 },
  summaryLine: { fontSize: 12.5, color: colors.muted, fontWeight: "500", marginTop: spacing.sm },
  summaryNum: { fontFamily: monoFont, fontWeight: "700", color: colors.onSurface },
  statusWrap: { flexDirection: "row", alignItems: "center", gap: 5 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  markToday: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary },
  rangeError: { color: colors.error, fontSize: 12.5, fontWeight: "600", marginTop: spacing.md },
  attValue: { fontWeight: "800", color: colors.onSurface },
  summary: { marginTop: spacing.md },
  summaryTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryValueRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, marginTop: 2 },
  summaryValue: { flexShrink: 1, fontFamily: monoFont, fontSize: 26, fontWeight: "800", color: colors.onSurface },
  marginText: { fontSize: 12, fontWeight: "700", color: colors.success },
  listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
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
