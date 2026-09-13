import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  formatCurrency,
  getSupervisorBalance,
  getUserById,
} from "../../src/store";
import type { SupervisorLedgerRow } from "../../src/store";
import type { User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";

type TxnType = "all" | "advance" | "settlement" | "trip" | "expense";
type PayMode = "all" | "cash" | "upi" | "bank" | "cheque" | "other";

const TYPE_OPTIONS: { key: TxnType; label: string }[] = [
  { key: "all", label: "All" },
  { key: "advance", label: "Advance" },
  { key: "settlement", label: "Settled" },
  { key: "trip", label: "Trips" },
  { key: "expense", label: "Expenses" },
];
const MODE_OPTIONS: { key: PayMode; label: string }[] = [
  { key: "all", label: "All" },
  { key: "cash", label: "Cash" },
  { key: "upi", label: "UPI" },
  { key: "bank", label: "Bank" },
  { key: "cheque", label: "Cheque" },
  { key: "other", label: "Other" },
];

/**
 * Complete transaction history page reached from the wallet's
 * "See History" button. Includes Date, Transaction Type and Payment
 * Mode filters so a supervisor can quickly narrow down to just the
 * rows they care about.
 */
export default function SupervisorTransactionHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string }>();
  const supervisorId = params.id as string;

  const [supervisor, setSupervisor] = useState<User | null>(null);
  const [rows, setRows] = useState<SupervisorLedgerRow[]>([]);

  const [fromDate, setFromDate] = useState<string | null>(null);
  const [toDate, setToDate] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<TxnType>("all");
  const [modeFilter, setModeFilter] = useState<PayMode>("all");
  const [showFromPicker, setShowFromPicker] = useState(false);
  const [showToPicker, setShowToPicker] = useState(false);

  const load = useCallback(async () => {
    if (!supervisorId) return;
    const [u, s] = await Promise.all([
      getUserById(supervisorId),
      getSupervisorBalance(supervisorId),
    ]);
    setSupervisor(u || null);
    setRows(s.rows);
  }, [supervisorId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      const d = (r.date || "").slice(0, 10);
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      if (typeFilter !== "all" && r.kind !== typeFilter) return false;
      if (modeFilter !== "all") {
        const pm = (r.paymentMethod || "").toLowerCase();
        if (modeFilter === "other") {
          const known = ["cash", "upi", "bank", "cheque"];
          if (!pm || known.includes(pm)) return false;
        } else if (!pm.includes(modeFilter)) return false;
      }
      return true;
    });
  }, [rows, fromDate, toDate, typeFilter, modeFilter]);

  const totals = useMemo(() => {
    let inSum = 0;
    let outSum = 0;
    for (const r of filtered) {
      if (r.amount > 0) inSum += r.amount;
      else outSum += -r.amount;
    }
    return { inSum, outSum, count: filtered.length };
  }, [filtered]);

  const grouped = useMemo(() => {
    const map = new Map<string, SupervisorLedgerRow[]>();
    for (const r of filtered) {
      const key = (r.date || "—").slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, list]) => ({ date, rows: list }));
  }, [filtered]);

  const clearFilters = () => {
    setFromDate(null);
    setToDate(null);
    setTypeFilter("all");
    setModeFilter("all");
  };
  const filterActive =
    fromDate || toDate || typeFilter !== "all" || modeFilter !== "all";

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={supervisor ? supervisor.name : "Transaction History"}
        subtitle="Complete transaction history"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {/* Filter block */}
        <View style={styles.filterCard}>
          <View style={styles.filterHeadRow}>
            <Text style={styles.filterHead}>Filters</Text>
            {filterActive ? (
              <Pressable
                onPress={clearFilters}
                testID="clear-filters"
                hitSlop={6}
              >
                <Text style={styles.clearTxt}>Clear</Text>
              </Pressable>
            ) : null}
          </View>

          {/* Date range */}
          <Text style={styles.filterLbl}>Date range</Text>
          <View style={styles.rangeRow}>
            <Pressable
              testID="filter-from"
              onPress={() => setShowFromPicker(true)}
              style={styles.dateInput}
            >
              <Ionicons name="calendar-outline" size={14} color={colors.muted} />
              <Text
                style={[
                  styles.dateInputTxt,
                  !fromDate && { color: colors.muted },
                ]}
              >
                {fromDate ? formatDay(fromDate) : "From date"}
              </Text>
            </Pressable>
            <Text style={styles.rangeSep}>→</Text>
            <Pressable
              testID="filter-to"
              onPress={() => setShowToPicker(true)}
              style={styles.dateInput}
            >
              <Ionicons name="calendar-outline" size={14} color={colors.muted} />
              <Text
                style={[
                  styles.dateInputTxt,
                  !toDate && { color: colors.muted },
                ]}
              >
                {toDate ? formatDay(toDate) : "To date"}
              </Text>
            </Pressable>
          </View>

          {/* Transaction type chips */}
          <Text style={styles.filterLbl}>Transaction type</Text>
          <View style={styles.chipRow}>
            {TYPE_OPTIONS.map((opt) => {
              const active = typeFilter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  testID={`type-${opt.key}`}
                  onPress={() => setTypeFilter(opt.key)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text
                    style={[
                      styles.chipTxt,
                      active && styles.chipTxtActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Payment mode chips */}
          <Text style={styles.filterLbl}>Payment mode</Text>
          <View style={styles.chipRow}>
            {MODE_OPTIONS.map((opt) => {
              const active = modeFilter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  testID={`mode-${opt.key}`}
                  onPress={() => setModeFilter(opt.key)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text
                    style={[
                      styles.chipTxt,
                      active && styles.chipTxtActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Totals strip */}
        <View style={styles.totalsRow}>
          <View style={styles.totalCell}>
            <Text style={styles.totalLbl}>Received</Text>
            <Text style={[styles.totalAmt, { color: colors.success }]}>
              +{formatCurrency(totals.inSum)}
            </Text>
          </View>
          <View style={styles.totalCell}>
            <Text style={styles.totalLbl}>Spent</Text>
            <Text style={[styles.totalAmt, { color: colors.danger }]}>
              −{formatCurrency(totals.outSum)}
            </Text>
          </View>
          <View style={styles.totalCell}>
            <Text style={styles.totalLbl}>Rows</Text>
            <Text style={styles.totalAmt}>{totals.count}</Text>
          </View>
        </View>

        {grouped.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="time-outline" size={28} color={colors.muted} />
            <Text style={styles.emptyTxt}>
              {filterActive
                ? "No transactions match the selected filters."
                : "No transactions yet."}
            </Text>
          </View>
        ) : (
          grouped.map((g) => {
            const dayTotal = g.rows.reduce((s, r) => s + r.amount, 0);
            const dayBg =
              dayTotal > 0
                ? styles.dayHeadPos
                : dayTotal < 0
                  ? styles.dayHeadNeg
                  : null;
            return (
              <View key={g.date} style={styles.dayCard}>
                <View style={[styles.dayHead, dayBg]}>
                  <Text style={styles.dayLabel}>{formatDay(g.date)}</Text>
                  <Text
                    style={[
                      styles.dayTotal,
                      dayTotal < 0
                        ? { color: colors.danger }
                        : { color: colors.success },
                    ]}
                  >
                    {dayTotal >= 0 ? "+" : "−"}
                    {formatCurrency(Math.abs(dayTotal))}
                  </Text>
                </View>
                {g.rows.map((r, idx) => (
                  <View
                    key={r.id}
                    style={[styles.row, idx === 0 && styles.rowFirst]}
                  >
                    <View
                      style={[
                        styles.dot,
                        r.kind === "advance"
                          ? { backgroundColor: colors.success }
                          : r.kind === "settlement"
                            ? { backgroundColor: colors.brandPrimary }
                            : r.kind === "trip"
                              ? { backgroundColor: colors.warning }
                              : { backgroundColor: colors.danger },
                      ]}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowLabel}>{r.label}</Text>
                      {r.note ? (
                        <Text style={styles.rowNote}>{r.note}</Text>
                      ) : null}
                      {r.paymentMethod ? (
                        <View style={styles.pmChip}>
                          <Text style={styles.pmChipTxt}>
                            {r.paymentMethod}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.rowAmt,
                        r.amount >= 0
                          ? { color: colors.success }
                          : { color: colors.danger },
                      ]}
                    >
                      {r.amount >= 0 ? "+" : "−"}
                      {formatCurrency(Math.abs(r.amount))}
                    </Text>
                  </View>
                ))}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Native date pickers — Android auto-dismisses, iOS shows in a modal */}
      {showFromPicker ? (
        <DatePickerSheet
          value={fromDate}
          onDismiss={() => setShowFromPicker(false)}
          onChange={(v) => {
            setFromDate(v);
            setShowFromPicker(false);
          }}
        />
      ) : null}
      {showToPicker ? (
        <DatePickerSheet
          value={toDate}
          onDismiss={() => setShowToPicker(false)}
          onChange={(v) => {
            setToDate(v);
            setShowToPicker(false);
          }}
        />
      ) : null}
    </View>
  );
}

function DatePickerSheet({
  value,
  onDismiss,
  onChange,
}: {
  value: string | null;
  onDismiss: () => void;
  onChange: (iso: string) => void;
}) {
  const initial = value ? new Date(value) : new Date();
  if (Platform.OS === "android") {
    return (
      <DateTimePicker
        value={initial}
        mode="date"
        display="default"
        onChange={(_e, d) => {
          if (d) onChange(toIso(d));
          else onDismiss();
        }}
      />
    );
  }
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onDismiss}>
      <Pressable style={styles.modalBg} onPress={onDismiss}>
        <Pressable style={styles.modalCard} onPress={() => {}}>
          <DateTimePicker
            value={initial}
            mode="date"
            display="inline"
            onChange={(_e, d) => {
              if (d) onChange(toIso(d));
            }}
          />
          <Pressable
            style={styles.modalDone}
            onPress={() => onChange(toIso(initial))}
          >
            <Text style={styles.modalDoneTxt}>Done</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}
function formatDay(iso: string): string {
  if (!iso || iso === "—") return "No date";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    weekday: "short",
  });
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  filterCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
    marginBottom: spacing.md,
  },
  filterHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  filterHead: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  clearTxt: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  filterLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 4,
  },
  rangeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dateInput: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  dateInputTxt: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  rangeSep: {
    fontSize: 14,
    color: colors.muted,
    fontWeight: "800",
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  chipTxt: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
  },
  chipTxtActive: {
    color: "#FFFFFF",
  },
  totalsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  totalCell: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: "center",
    gap: 2,
  },
  totalLbl: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  totalAmt: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  dayCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    marginBottom: spacing.md,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  dayHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surfaceSecondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dayHeadPos: { backgroundColor: "#DCFCE7" },
  dayHeadNeg: { backgroundColor: "#FEE2E2" },
  dayLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  dayTotal: {
    fontSize: 14,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowFirst: { borderTopWidth: 0 },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
  },
  rowNote: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 1,
  },
  rowAmt: {
    fontSize: 15,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  pmChip: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
  },
  pmChipTxt: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    gap: 8,
  },
  emptyTxt: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    width: "100%",
    maxWidth: 400,
  },
  modalDone: {
    marginTop: spacing.sm,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    paddingVertical: 10,
    alignItems: "center",
  },
  modalDoneTxt: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
});
