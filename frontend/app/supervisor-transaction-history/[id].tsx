import { useLoadingPopup } from "../../src/globalLoading";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import DateTimePicker from "@react-native-community/datetimepicker";
import {
  clearSupervisorLedgerForDay,
  formatCurrency,
  getSupervisorBalance,
  getUserById,
  restoreSupervisorLedgerEntries,
  updateSupervisorLedgerEntry,
} from "../../src/store";
import type { SupervisorLedgerRow } from "../../src/store";
import type { SupervisorLedgerType, User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";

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

  // Edit / clear state — a ledger row's stable id is prefixed "L:"
  // inside getSupervisorBalance so we strip it before hitting the
  // backend. Trip/expense rows carry "T:" / "E:" prefixes and are
  // treated as read-only from this screen (edit them from their
  // dedicated pages).
  const [editRow, setEditRow] = useState<SupervisorLedgerRow | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editType, setEditType] = useState<SupervisorLedgerType>("advance");
  const [editMode, setEditMode] = useState<string>("");
  const [editDate, setEditDate] = useState<string>("");
  const [editNote, setEditNote] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  useLoadingPopup(editSaving, "Saving...");
  const [editErr, setEditErr] = useState<string | null>(null);
  const [editDatePickerOpen, setEditDatePickerOpen] = useState(false);
  const [clearDay, setClearDay] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  useLoadingPopup(clearing, "Clearing...");
  const toast = useToast();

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
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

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

  const openEdit = (r: SupervisorLedgerRow) => {
    // The row id is prefixed "L:" for ledger entries; strip it before
    // patching so the backend / local list find the underlying row.
    setEditRow(r);
    setEditAmount(String(Math.abs(r.amount)));
    setEditType(r.kind === "advance" ? "advance" : "settlement");
    setEditMode(r.paymentMethod || "");
    setEditDate((r.date || "").slice(0, 10));
    setEditNote(r.note || "");
    setEditErr(null);
  };

  const saveEdit = async () => {
    if (!editRow) return;
    const amt = parseFloat(editAmount);
    if (!amt || amt <= 0) {
      setEditErr("Enter a valid amount");
      return;
    }
    if (!editDate) {
      setEditErr("Pick a date");
      return;
    }
    setEditSaving(true);
    setEditErr(null);
    try {
      const rawId = editRow.id.replace(/^L:/, "");
      await updateSupervisorLedgerEntry(rawId, {
        type: editType,
        amount: amt,
        date: editDate,
        note: editNote.trim() || undefined,
        paymentMethod: editMode.trim() || null,
      });
      toast.show("Transaction updated");
      setEditRow(null);
      await load();
    } catch (e: any) {
      setEditErr(e?.message || "Could not save changes");
    } finally {
      setEditSaving(false);
    }
  };

  const confirmClear = async () => {
    if (!clearDay) return;
    setClearing(true);
    try {
      const removed = await clearSupervisorLedgerForDay(supervisorId, clearDay);
      const n = removed.length;
      if (n === 0) {
        toast.show("Nothing to clear");
      } else {
        toast.show(
          `Cleared ${n} transaction${n === 1 ? "" : "s"}`,
          "success",
          {
            durationMs: 5000,
            action: {
              label: "Undo",
              onPress: async () => {
                await restoreSupervisorLedgerEntries(removed);
                toast.show(
                  `Restored ${n} transaction${n === 1 ? "" : "s"}`,
                  "info",
                );
                await load();
              },
            },
          },
        );
      }
      setClearDay(null);
      await load();
    } finally {
      setClearing(false);
    }
  };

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
                  <View style={styles.dayHeadRight}>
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
                    {/* Clear-day is only meaningful if at least one row
                        on this day is a ledger entry (advance/settlement).
                        Trip/expense rows aren't touched by clear. */}
                    {g.rows.some(
                      (r) =>
                        (r.kind === "advance" || r.kind === "settlement") &&
                        r.id.startsWith("L:"),
                    ) ? (
                      <Pressable
                        testID={`clear-day-${g.date}`}
                        onPress={() => setClearDay(g.date)}
                        style={({ pressed }) => [
                          styles.dayIconBtn,
                          pressed && { opacity: 0.7 },
                        ]}
                        hitSlop={6}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={14}
                          color={colors.danger}
                        />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
                {g.rows.map((r, idx) => {
                  const isLedger =
                    (r.kind === "advance" || r.kind === "settlement") &&
                    r.id.startsWith("L:");
                  return (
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
                      {isLedger ? (
                        <Pressable
                          testID={`edit-${r.id}`}
                          onPress={() => openEdit(r)}
                          style={({ pressed }) => [
                            styles.rowIconBtn,
                            pressed && { opacity: 0.7 },
                          ]}
                          hitSlop={6}
                        >
                          <Ionicons
                            name="pencil"
                            size={14}
                            color={colors.brandPrimary}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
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

      {/* Edit-row modal */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={!!editRow}
        onRequestClose={() => setEditRow(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBg}
        >
          <View style={styles.editCard}>
            <View style={styles.editHeadRow}>
              <Text style={styles.editTitle}>Edit transaction</Text>
              <Pressable
                onPress={() => setEditRow(null)}
                hitSlop={6}
                style={({ pressed }) => pressed && { opacity: 0.6 }}
              >
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
            {editErr ? (
              <View style={styles.editErr}>
                <Ionicons
                  name="alert-circle"
                  size={14}
                  color={colors.danger}
                />
                <Text style={styles.editErrTxt}>{editErr}</Text>
              </View>
            ) : null}
            <Text style={styles.editLbl}>Transaction type</Text>
            <View style={styles.chipRow}>
              {[
                { key: "advance" as const, label: "Advance" },
                { key: "settlement" as const, label: "Settled" },
              ].map((opt) => {
                const active = editType === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    testID={`edit-type-${opt.key}`}
                    onPress={() => setEditType(opt.key)}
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

            <Text style={styles.editLbl}>Amount</Text>
            <TextInput
              testID="edit-amount"
              value={editAmount}
              onChangeText={setEditAmount}
              keyboardType="decimal-pad"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              style={styles.editInput}
            />

            <Text style={styles.editLbl}>Payment mode</Text>
            <View style={styles.chipRow}>
              {["Cash", "UPI", "Bank", "Cheque", "Other"].map((m) => {
                const active = editMode.toLowerCase() === m.toLowerCase();
                return (
                  <Pressable
                    key={m}
                    testID={`edit-mode-${m.toLowerCase()}`}
                    onPress={() => setEditMode(active ? "" : m)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text
                      style={[
                        styles.chipTxt,
                        active && styles.chipTxtActive,
                      ]}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.editLbl}>Date</Text>
            <Pressable
              testID="edit-date"
              onPress={() => setEditDatePickerOpen(true)}
              style={styles.editInput}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: "700",
                  color: editDate ? colors.onSurface : colors.muted,
                }}
              >
                {editDate ? formatDay(editDate) : "Pick a date"}
              </Text>
            </Pressable>

            <Text style={styles.editLbl}>Remarks (optional)</Text>
            <TextInput
              testID="edit-note"
              value={editNote}
              onChangeText={setEditNote}
              placeholder="Enter Note"
              placeholderTextColor={colors.muted}
              style={styles.editInput}
            />

            <View style={styles.editActions}>
              <Pressable
                onPress={() => setEditRow(null)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="edit-save"
                onPress={saveEdit}
                disabled={editSaving}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {"Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {editDatePickerOpen ? (
        <DatePickerSheet
          value={editDate}
          onDismiss={() => setEditDatePickerOpen(false)}
          onChange={(v) => {
            setEditDate(v);
            setEditDatePickerOpen(false);
          }}
        />
      ) : null}

      {/* Clear-day confirmation */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={!!clearDay}
        onRequestClose={() => setClearDay(null)}
      >
        <View style={styles.modalBg}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="warning" size={28} color={colors.danger} />
            </View>
            <Text style={styles.confirmTitle}>{"Clear day's transactions?"}</Text>
            <Text style={styles.confirmMsg}>
              Are you sure you want to clear all transactions for{" "}
              {clearDay ? formatDay(clearDay) : ""}? Only advances and
              settlements are cleared — trips and expenses stay intact.
            </Text>
            <View style={styles.editActions}>
              <Pressable
                onPress={() => setClearDay(null)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="clear-day-confirm"
                onPress={confirmClear}
                disabled={clearing}
                style={[
                  styles.modalBtn,
                  styles.modalBtnDanger,
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {"Clear day"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
    <Modal
        statusBarTranslucent
        navigationBarTranslucent transparent animationType="fade" visible onRequestClose={onDismiss}>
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
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const wd = d.toLocaleDateString(undefined, { weekday: "short" });
  return `${wd}, ${dd}/${mm}/${d.getFullYear()}`;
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
  // ── Edit / Clear row+day controls ──────────────────────────────
  dayHeadRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dayIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.danger,
  },
  rowIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
  editCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 420,
    gap: 6,
  },
  editHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  editTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  editLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 6,
  },
  editInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    // Semibold — inline amount/note editing in the transaction sheet.
    fontWeight: "600",
    color: colors.onSurface,
    backgroundColor: colors.background,
  },
  editErr: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF2F2",
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
  },
  editErrTxt: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },
  editActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalBtn: {
    flex: 1,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnGhost: {
    backgroundColor: colors.surfaceSecondary,
  },
  modalBtnGhostText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.muted,
  },
  modalBtnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  modalBtnDanger: {
    backgroundColor: colors.danger,
  },
  modalBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  // Confirm-clear dialog
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 400,
    gap: 10,
  },
  confirmIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#FEF2F2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    alignSelf: "center",
  },
  confirmTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
  },
  confirmMsg: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 4,
  },
});
