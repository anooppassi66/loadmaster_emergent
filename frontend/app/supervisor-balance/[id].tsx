import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addDriverAdvance,
  addDriverSettlement,
  addSupervisorAdvance,
  addSupervisorSettlement,
  clearSupervisorLedgerForDay,
  deleteExpense,
  deleteSupervisorLedgerEntry,
  formatCurrency,
  getDriver,
  getDriverBalance,
  getSupervisorBalance,
  getUserById,
  listTrips,
  restoreSupervisorLedgerEntries,
  updateExpense,
  updateSupervisorLedgerEntry,
} from "../../src/store";
import type {
  SupervisorLedgerRow,
} from "../../src/store";
import type { SupervisorLedgerType, Trip, User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";

/**
 * Detail page for a single supervisor's advance & expense ledger.
 * Admin can see date-wise transactions and add advances or record a
 * settlement. Supervisors themselves can also open this page to view
 * their own balance (route is gated by AuthGate → only accessible for
 * the supervisor whose id matches the current session).
 */
export default function SupervisorBalanceDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // `type=driver` reuses this same screen to render a driver's advance
  // ledger using the EXACT same layout as the supervisor balance page.
  // Everything else (styles, modals, section headers) stays identical;
  // only the data source and the save/edit calls swap when kind=driver.
  const params = useLocalSearchParams<{ id: string; type?: string }>();
  const supervisorId = params.id as string;
  const kind: "supervisor" | "driver" =
    params.type === "driver" ? "driver" : "supervisor";
  const isDriver = kind === "driver";

  const [supervisor, setSupervisor] = useState<User | null>(null);
  // Only set when kind=driver. Carries the display name + optional
  // phone used in the header subtitle.
  const [driverName, setDriverName] = useState<string>("");
  const [snapshot, setSnapshot] = useState<Awaited<
    ReturnType<typeof getSupervisorBalance>
  > | null>(null);
  // Trips + the driver's linked login id — needed by the date-wise
  // Advance Payments section to list each load (Customer / DC / Qty /
  // Rate / Amount) that deducted from a day's advance.
  const [allTrips, setAllTrips] = useState<Trip[]>([]);
  const [driverUserId, setDriverUserId] = useState<string | null>(null);
  const [addAdvanceOpen, setAddAdvanceOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Payment mode for the new Advance (Cash / UPI / Bank / Cheque). We
  // default to Cash because it's the most common walk-up scenario.
  const [advanceMethod, setAdvanceMethod] = useState("Cash");

  // Edit / clear state for the "Transaction History — Today" card.
  // The "L:" prefix on ledger rows must be stripped before hitting the
  // backend. Trip/expense rows are read-only from this screen.
  const [editRow, setEditRow] = useState<SupervisorLedgerRow | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editType, setEditType] = useState<SupervisorLedgerType>("advance");
  const [editMode, setEditMode] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [clearDay, setClearDay] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const load = useCallback(async () => {
    if (!supervisorId) return;
    if (isDriver) {
      const [d, s, ts] = await Promise.all([
        getDriver(supervisorId),
        getDriverBalance(supervisorId),
        listTrips(),
      ]);
      setDriverName(d?.name || "Driver");
      setDriverUserId(d?.userId || null);
      setSupervisor(null);
      setSnapshot(s);
      setAllTrips(ts);
    } else {
      const [u, s, ts] = await Promise.all([
        getUserById(supervisorId),
        getSupervisorBalance(supervisorId),
        listTrips(),
      ]);
      setSupervisor(u || null);
      setDriverName("");
      setDriverUserId(null);
      setSnapshot(s);
      setAllTrips(ts);
    }
  }, [supervisorId, isDriver]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  // Local calendar day in YYYY-MM-DD so both the main page filter and
  // the "today" chip in the header always agree with what the device
  // clock currently shows.
  const todayKey = useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  const grouped = useMemo(() => {
    if (!snapshot) return [] as { date: string; rows: SupervisorLedgerRow[] }[];
    // Main page: only today's transactions. Full history lives on the
    // dedicated "See History" page so the wallet stays scannable.
    const todayRows = snapshot.rows.filter(
      (r) => (r.date || "").slice(0, 10) === todayKey,
    );
    if (todayRows.length === 0) return [];
    return [{ date: todayKey, rows: todayRows }];
  }, [snapshot, todayKey]);

  // Only TODAY's advance-received transactions. Full advance history
  // (across every date) is a tap away via the "See All" link.
  const advances = useMemo(() => {
    if (!snapshot) return [] as SupervisorLedgerRow[];
    return snapshot.rows
      .filter(
        (r) => r.kind === "advance" && (r.date || "").slice(0, 10) === todayKey,
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [snapshot, todayKey]);
  const totalAdvanced = advances.reduce((s, r) => s + Math.max(0, r.amount), 0);

  /* ── Date-wise Advance Payment sections ─────────────────────────
     One section per date that received a wallet advance. Under each
     date heading we list every load (Customer / DC / Qty / Rate /
     Amount) and expense usage that deducted from that day's advance
     in chronological order, showing the running Remaining Balance
     after each deduction. Same-date settlements appear inside the
     same section. Footer: SETTLED when the day's advance is fully
     consumed/returned, otherwise REMAINING ₹X. New advance days
     create new sections — previous records are never touched. */
  const advanceSections = useMemo(() => {
    if (!snapshot) return [];
    type Item = {
      id: string;
      kind: "load" | "usage" | "settlement";
      sortKey: string;
      title: string;
      lines: string[];
      amount: number;
      remainingAfter: number;
    };
    // Per-date wallet advances (admin direct-pay rows carry amount 0
    // in the snapshot feed, so they never open a section).
    const advByDate = new Map<string, number>();
    const usageByDate = new Map<string, SupervisorLedgerRow[]>();
    const settleByDate = new Map<string, SupervisorLedgerRow[]>();
    for (const r of snapshot.rows) {
      const d = (r.date || "").slice(0, 10);
      if (!d) continue;
      if (r.kind === "advance" && r.amount > 0) {
        advByDate.set(d, (advByDate.get(d) || 0) + r.amount);
      } else if (r.kind === "expense") {
        const list = usageByDate.get(d) || [];
        list.push(r);
        usageByDate.set(d, list);
      } else if (r.kind === "settlement") {
        const list = settleByDate.get(d) || [];
        list.push(r);
        settleByDate.set(d, list);
      }
    }
    if (advByDate.size === 0) return [];
    // Loads that deducted from the advance wallet — the exact same
    // filters the balance math uses, so the sections always tie out.
    const loadTrips = allTrips.filter((t) => {
      const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
      if (amt <= 0) return false;
      if (isDriver) {
        return (
          t.driverId === supervisorId &&
          t.paymentSource === "advance" &&
          driverUserId != null &&
          t.loadingByUserId === driverUserId
        );
      }
      return (
        t.createdByUserId === supervisorId &&
        t.paymentSource !== "admin_paid"
      );
    });
    // One section per advance date, oldest first for FIFO allocation.
    const sectionsArr: {
      date: string;
      advanceTotal: number;
      items: Item[];
      remaining: number;
    }[] = [...advByDate.entries()]
      .map(([date, total]) => ({
        date,
        advanceTotal: total,
        items: [] as Item[],
        remaining: total,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    // Every load / usage that drew from the advance wallet, in
    // chronological order. Each deduction is allocated FIFO to the
    // earliest advance section (on/before its date) that still has
    // balance — i.e. "the advance that paid for it". If no section
    // qualifies (advance exhausted or the load predates any advance),
    // the latest eligible section absorbs the overrun so the running
    // numbers still tie out with the wallet.
    type Deduction = Item & { date: string };
    const allDeductions: Deduction[] = [];
    for (const t of loadTrips) {
      const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
      allDeductions.push({
        id: `load-${t.id}`,
        kind: "load",
        date: (t.date || "").slice(0, 10),
        sortKey: t.createdAt || "",
        title: `Customer: ${t.customerName || "-"}`,
        lines: [
          `DC ${t.dcNo || "-"}`,
          `Quantity: ${t.purchaseQuantity} Ton · Rate: ${formatCurrency(t.purchaseRate || 0)}`,
        ],
        amount: amt,
        remainingAfter: 0,
      });
    }
    for (const [d, rows] of usageByDate) {
      for (const r of rows) {
        allDeductions.push({
          id: `usage-${r.id}`,
          kind: "usage",
          date: d,
          sortKey: r.createdAt || "",
          title: r.label,
          lines: r.note ? [r.note] : [],
          amount: Math.abs(r.amount),
          remainingAfter: 0,
        });
      }
    }
    allDeductions.sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.sortKey.localeCompare(b.sortKey),
    );
    for (const d of allDeductions) {
      let sec = sectionsArr.find(
        (s) => s.date <= d.date && s.remaining > 0,
      );
      if (!sec) {
        const eligible = sectionsArr.filter((s) => s.date <= d.date);
        sec =
          eligible[eligible.length - 1] ||
          sectionsArr[sectionsArr.length - 1];
      }
      if (!sec) continue;
      sec.remaining -= d.amount;
      d.remainingAfter = sec.remaining;
      sec.items.push(d);
    }
    // Same-date settlements land inside their own date section.
    for (const [date, rows] of settleByDate) {
      const sec = sectionsArr.find((s) => s.date === date);
      if (!sec) continue;
      for (const r of rows) {
        sec.remaining -= Math.abs(r.amount);
        sec.items.push({
          id: `settle-${r.id}`,
          kind: "settlement",
          sortKey: r.createdAt || "",
          title: "Settlement Amount",
          lines: r.note ? [r.note] : [],
          amount: Math.abs(r.amount),
          remainingAfter: sec.remaining,
        });
      }
    }
    // Display newest date first; previous records are never altered.
    sectionsArr.sort((a, b) => b.date.localeCompare(a.date));
    return sectionsArr;
  }, [snapshot, allTrips, isDriver, supervisorId, driverUserId]);


  const openAddAdvance = () => {
    setAmount("");
    setNote("");
    setAdvanceMethod("Cash");
    setAddAdvanceOpen(true);
  };
  const openSettle = () => {
    setAmount("");
    setNote("");
    setSettleOpen(true);
  };

  // ── Section-level actions (SETTLE / EDIT / DELETE per advance date)
  // Pre-fills the Settle modal with the section's remaining balance so
  // one tap closes out that day's advance.
  const openSectionSettle = (sec: {
    date: string;
    remaining: number;
  }) => {
    setAmount(sec.remaining > 0 ? String(Math.round(sec.remaining)) : "");
    setNote(`Settlement for ${formatSecDate(sec.date)}`);
    setSettleOpen(true);
  };
  // Opens the Edit modal pre-pointed at the day's advance row. If the
  // day had multiple advances we edit the first — subsequent edits
  // can be done row-by-row from the full "See History" page.
  const openSectionEdit = (sec: { date: string }) => {
    if (!snapshot) return;
    const row = snapshot.rows.find(
      (r) =>
        r.kind === "advance" &&
        (r.date || "").slice(0, 10) === sec.date &&
        r.amount > 0,
    );
    if (!row) {
      toast.show("No advance row found for this date");
      return;
    }
    openEdit(row);
  };
  // DELETE scoped to a single advance date — only the advance rows
  // for that date are removed. Loads, usage expenses, and settlements
  // are left untouched.
  const deleteSectionAdvance = (sec: { date: string }) => {
    Alert.alert(
      "Delete Advance?",
      `Remove all advance entries recorded on ${formatSecDate(sec.date)}? Loads and settlements on this date are kept.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            if (!snapshot) return;
            const targets = snapshot.rows.filter(
              (r) =>
                r.kind === "advance" &&
                (r.date || "").slice(0, 10) === sec.date &&
                r.amount > 0,
            );
            let removed = 0;
            for (const r of targets) {
              const raw = r.id.replace(/^[LE]:/, "");
              try {
                if (r.id.startsWith("L:")) {
                  await deleteSupervisorLedgerEntry(raw);
                } else {
                  await deleteExpense(raw);
                }
                removed++;
              } catch {
                /* best-effort — continue */
              }
            }
            toast.show(
              removed
                ? `Deleted ${removed} advance ${removed === 1 ? "entry" : "entries"}`
                : "Nothing to delete",
              removed ? "success" : "info",
            );
            await load();
          },
        },
      ],
    );
  };
  const submitAdvance = async () => {
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      toast.show("Enter a valid amount");
      return;
    }
    setSaving(true);
    try {
      if (isDriver) {
        await addDriverAdvance(supervisorId, a, {
          note: note.trim() || `${advanceMethod} advance`,
          paymentMethod: advanceMethod,
        });
      } else {
        await addSupervisorAdvance(supervisorId, a, {
          note: note.trim() || `${advanceMethod} advance`,
          paymentMethod: advanceMethod,
        });
      }
      toast.show(
        `Advance of ${formatCurrency(a)} · ${advanceMethod} recorded`,
      );
      setAddAdvanceOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };
  const submitSettle = async () => {
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      toast.show("Enter a valid amount");
      return;
    }
    setSaving(true);
    try {
      if (isDriver) {
        await addDriverSettlement(supervisorId, a, {
          note: note.trim() || "Balance settled",
        });
      } else {
        await addSupervisorSettlement(supervisorId, a, {
          note: note.trim() || "Balance settled",
        });
      }
      toast.show(`Settled ${formatCurrency(a)}`);
      setSettleOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (r: SupervisorLedgerRow) => {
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
      if (editRow.id.startsWith("E:")) {
        // Driver advance rows (and the supervisor "trip purchase" /
        // "expense" rows that reach this branch for completeness) are
        // backed by the expenses collection — not supervisor_ledger.
        // We patch the Expense directly and let the balance snapshot
        // re-compute on reload.
        const rawId = editRow.id.replace(/^E:/, "");
        // Map ledger type back to the matching expense category so
        // flipping advance ↔ settlement during edit works for drivers.
        const nextCategory =
          editType === "advance"
            ? "Driver Advance"
            : // The "settlement" type on a driver row is a salary pay-out.
              "Driver Salary";
        await updateExpense(rawId, {
          amount: amt,
          date: editDate,
          note: editNote.trim() || undefined,
          paymentMethod: editMode.trim() || null,
          ...(isDriver ? { category: nextCategory } : {}),
        } as any);
      } else {
        const rawId = editRow.id.replace(/^L:/, "");
        await updateSupervisorLedgerEntry(rawId, {
          type: editType,
          amount: amt,
          date: editDate,
          note: editNote.trim() || undefined,
          paymentMethod: editMode.trim() || null,
        });
      }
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

  if ((!supervisor && !isDriver) || !snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ScreenHeader
          title={isDriver ? "Driver Balance" : "Supervisor Balance"}
          onBack={() => router.back()}
        />
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTxt}>Loading…</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={isDriver ? driverName : supervisor?.name || ""}
        subtitle="Advance & expense ledger"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View style={styles.summaryCard} testID="sup-balance-summary">
          <Text style={styles.summaryLbl}>Remaining Balance</Text>
          <Text
            style={[
              styles.summaryAmt,
              snapshot.remaining < 0 && { color: colors.danger },
            ]}
          >
            {formatCurrency(snapshot.remaining)}
          </Text>
          <View style={styles.summaryGrid}>
            <SummaryCell
              label="Total Advance"
              value={formatCurrency(snapshot.totalAdvance)}
            />
            <SummaryCell
              label="Today's Expenses"
              value={formatCurrency(snapshot.todayExpenses)}
            />
            <SummaryCell
              label="Total Expenses"
              value={formatCurrency(snapshot.totalExpenses)}
            />
            <SummaryCell
              label="Settled"
              value={formatCurrency(snapshot.totalSettled)}
            />
            <SummaryCell
              label="Trip Purchases"
              value={formatCurrency(snapshot.totalTrips)}
            />
            <SummaryCell
              label="Diesel / Fuel"
              value={formatCurrency(snapshot.totalDiesel)}
            />
          </View>
        </View>

        <View style={{ height: spacing.sm }} />

        {/* ── ADVANCE PAYMENTS — DATE WISE ──────────────────────────
            One card per advance date: heading carries the day's total
            advance, loads/usage rows deduct with a running Remaining
            Balance after each, same-date settlements sit inside, and
            the footer stamps SETTLED or REMAINING ₹X. */}
        {advanceSections.length > 0 ? (
          <>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.timelineTitle}>Advance Payments</Text>
                <Text style={styles.sectionSub}>
                  Date-wise advance & load deduction
                </Text>
              </View>
            </View>
            {advanceSections.map((sec) => (
              <View
                key={sec.date}
                style={styles.advSecCard}
                testID={`advsec-${sec.date}`}
              >
                <Text style={styles.advSecHead}>
                  {formatSecDate(sec.date)} · Advance Amount{" "}
                  {formatCurrency(sec.advanceTotal)}
                </Text>
                {sec.items.length === 0 ? (
                  <Text style={styles.advSecEmpty}>
                    No loads or settlements on this date.
                  </Text>
                ) : (
                  sec.items.map((it) => (
                    <View key={it.id} style={styles.advSecItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.advSecItemTitle}>{it.title}</Text>
                        {it.lines.map((l, i) => (
                          <Text key={i} style={styles.advSecItemLine}>
                            {l}
                          </Text>
                        ))}
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text
                          style={[
                            styles.advSecItemAmt,
                            it.kind === "settlement" && {
                              color: colors.brandPrimary,
                            },
                          ]}
                        >
                          −{formatCurrency(it.amount)}
                        </Text>
                        <Text style={styles.advSecItemRem}>
                          Remaining {formatCurrency(it.remainingAfter)}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
                <View style={styles.advSecFooter}>
                  <View style={styles.advSecActions}>
                    <Pressable
                      onPress={() => openSectionSettle(sec)}
                      style={({ pressed }) => [
                        styles.advSecActionBtn,
                        styles.advSecActionSettle,
                        pressed && { opacity: 0.75 },
                      ]}
                      testID={`advsec-settle-${sec.date}`}
                    >
                      <Ionicons name="checkmark-circle" size={13} color={colors.onBrand} />
                      <Text style={styles.advSecActionTxt}>SETTLE</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => openSectionEdit(sec)}
                      style={({ pressed }) => [
                        styles.advSecActionBtn,
                        styles.advSecActionEdit,
                        pressed && { opacity: 0.75 },
                      ]}
                      testID={`advsec-edit-${sec.date}`}
                    >
                      <Ionicons name="create" size={13} color={colors.brandPrimary} />
                      <Text
                        style={[
                          styles.advSecActionTxt,
                          { color: colors.brandPrimary },
                        ]}
                      >
                        EDIT
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => deleteSectionAdvance(sec)}
                      style={({ pressed }) => [
                        styles.advSecActionBtn,
                        styles.advSecActionDelete,
                        pressed && { opacity: 0.75 },
                      ]}
                      testID={`advsec-delete-${sec.date}`}
                    >
                      <Ionicons name="trash" size={13} color={colors.danger} />
                      <Text
                        style={[
                          styles.advSecActionTxt,
                          { color: colors.danger },
                        ]}
                      >
                        DELETE
                      </Text>
                    </Pressable>
                  </View>
                  {sec.remaining === 0 ? (
                    <View
                      style={styles.advSecSettledBadge}
                      testID={`advsec-settled-${sec.date}`}
                    >
                      <Text style={styles.advSecSettledTxt}>SETTLED</Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.advSecRemainBadge,
                        sec.remaining < 0 && { backgroundColor: "#FEE2E2" },
                      ]}
                      testID={`advsec-remaining-${sec.date}`}
                    >
                      <Text
                        style={[
                          styles.advSecRemainTxt,
                          sec.remaining < 0 && { color: colors.danger },
                        ]}
                      >
                        REMAINING {formatCurrency(sec.remaining)}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            ))}
            <View style={{ height: spacing.sm }} />
          </>
        ) : null}

        {/* Dedicated Advance Payments section — TODAY's advances only.
            Full history is one tap away via "See All" to keep the wallet
            page short and scannable. */}
        <View style={styles.sectionHead}>
          <View style={{ flex: 1 }}>
            <Text style={styles.timelineTitle}>
              Advance Received — Today
            </Text>
            <Text style={styles.sectionSub}>{formatDay(todayKey)}</Text>
          </View>
          <Pressable
            testID="sup-adv-see-all"
            onPress={() =>
              router.push(
                isDriver
                  ? `/driver-advance-history/${supervisorId}`
                  : `/supervisor-advance-history/${supervisorId}`,
              )
            }
            style={({ pressed }) => [
              styles.linkBtn,
              pressed && { opacity: 0.7 },
            ]}
            hitSlop={8}
          >
            <Text style={styles.linkBtnText}>See All</Text>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={colors.brandPrimary}
            />
          </Pressable>
        </View>
        <View style={styles.advCard} testID="sup-advance-details">
          <View style={styles.advSummaryRow}>
            <Text style={styles.advSummaryLbl}>Today's Advance Received</Text>
            <Text style={styles.advSummaryAmt}>
              {formatCurrency(totalAdvanced)}
            </Text>
          </View>
          {advances.length === 0 ? (
            <View style={styles.advEmpty}>
              <Ionicons name="wallet-outline" size={22} color={colors.muted} />
              <Text style={styles.advEmptyTxt}>
                No advance payments received today.
              </Text>
            </View>
          ) : (
            advances.map((r) => (
              <View key={`adv-${r.id}`} style={styles.advRow}>
                <View style={styles.advDateBox}>
                  <Text style={styles.advDateDay}>
                    {formatAdvDay(r.date)}
                  </Text>
                  <Text style={styles.advDateMon}>
                    {formatAdvMon(r.date)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.advLabel}>{r.label || "Advance"}</Text>
                  {r.note ? (
                    <Text style={styles.advNote}>{r.note}</Text>
                  ) : null}
                </View>
                <Text style={styles.advAmt}>
                  +{formatCurrency(Math.max(0, r.amount))}
                </Text>
              </View>
            ))
          )}
        </View>

        <View style={{ height: spacing.md }} />

        <View style={styles.sectionHead}>
          <View style={{ flex: 1 }}>
            <Text style={styles.timelineTitle}>
              Transaction History — Today
            </Text>
            <Text style={styles.sectionSub}>{formatDay(todayKey)}</Text>
          </View>
        </View>
        {grouped.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTxt}>
              No transactions today yet. Start by recording an advance.
            </Text>
          </View>
        ) : (
          grouped.map((g) => {
            const dayTotal = g.rows.reduce((s, r) => s + r.amount, 0);
            const dayIn = g.rows
              .filter((r) => r.amount > 0)
              .reduce((s, r) => s + r.amount, 0);
            const dayOut = -g.rows
              .filter((r) => r.amount < 0)
              .reduce((s, r) => s + r.amount, 0);
            // Tint the day header: light green when net is positive
            // (money coming in), light red when negative (money going
            // out), neutral if the day cancels to zero.
            const dayBg =
              dayTotal > 0
                ? styles.dayHeadPos
                : dayTotal < 0
                  ? styles.dayHeadNeg
                  : null;
            return (
              <View key={g.date} style={styles.dayGroup}>
                <View style={[styles.dayHead, dayBg]}>
                  <Text style={styles.dayLabel}>{formatDay(g.date)}</Text>
                  <View style={styles.dayHeadRight}>
                    <Text
                      style={[
                        styles.dayTotal,
                        dayTotal < 0 ? styles.rowAmtNeg : styles.rowAmtPos,
                      ]}
                    >
                      {dayTotal >= 0 ? "+" : "−"}
                      {formatCurrency(Math.abs(dayTotal))}
                    </Text>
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
                {dayIn > 0 || dayOut > 0 ? (
                  <View style={styles.daySubRow}>
                    {dayIn > 0 ? (
                      <Text style={styles.dayInSub}>
                        Received {formatCurrency(dayIn)}
                      </Text>
                    ) : null}
                    {dayOut > 0 ? (
                      <Text style={styles.dayOutSub}>
                        Spent {formatCurrency(dayOut)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {g.rows.map((r, idx) => {
                  // Only divide rows from each other; header already has
                  // its own bottom border so the first row shouldn't
                  // double up when there is no sub-row above it.
                  const needsTop = idx > 0 || dayIn > 0 || dayOut > 0;
                  const isLedger =
                    (r.kind === "advance" || r.kind === "settlement") &&
                    r.id.startsWith("L:");
                  return (
                    <View
                      key={r.id}
                      style={[styles.row, !needsTop && styles.rowNoTop]}
                      testID={`sup-row-${r.id}`}
                    >
                      <View
                        style={[
                          styles.dot,
                          r.kind === "advance"
                            ? styles.dotAdvance
                            : r.kind === "settlement"
                              ? styles.dotSettle
                              : r.kind === "trip"
                                ? styles.dotTrip
                                : styles.dotExpense,
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowLabel}>{r.label}</Text>
                        {r.note ? (
                          <Text style={styles.rowNote}>{r.note}</Text>
                        ) : null}
                      </View>
                      <Text
                        style={[
                          styles.rowAmt,
                          r.amount >= 0 ? styles.rowAmtPos : styles.rowAmtNeg,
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

        {/* Full history entry point — always visible so the supervisor
            can access earlier days even when today is empty. */}
        <Pressable
          testID="sup-txn-see-history"
          onPress={() =>
            router.push(
              isDriver
                ? `/driver-advance-history/${supervisorId}`
                : `/supervisor-transaction-history/${supervisorId}`,
            )
          }
          style={({ pressed }) => [
            styles.seeHistoryBtn,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="time-outline" size={16} color={colors.brandPrimary} />
          <Text style={styles.seeHistoryText}>See History</Text>
          <Ionicons
            name="chevron-forward"
            size={16}
            color={colors.brandPrimary}
          />
        </Pressable>
      </ScrollView>

      {/* Add Advance modal */}
      <Modal
        transparent
        animationType="fade"
        visible={addAdvanceOpen}
        onRequestClose={() => setAddAdvanceOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Advance</Text>
            <Text style={styles.modalHint}>
              Hand cash to {isDriver ? driverName : supervisor?.name || "them"}. It will be added to their
              available balance and logged in this ledger.
            </Text>
            <TextInput
              testID="advance-amount"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              style={styles.input}
            />
            <Text style={styles.editLbl}>Payment Mode</Text>
            <View style={styles.editChipRow}>
              {["Cash", "UPI", "Bank", "Cheque"].map((m) => {
                const active = advanceMethod === m;
                return (
                  <Pressable
                    key={m}
                    testID={`adv-method-${m.toLowerCase()}`}
                    onPress={() => setAdvanceMethod(m)}
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
                      ]}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              testID="advance-note"
              placeholder="Note (optional)"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setAddAdvanceOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="advance-save"
                disabled={saving}
                onPress={submitAdvance}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  saving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {saving ? "Saving…" : "Save Advance"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Settle modal */}
      <Modal
        transparent
        animationType="fade"
        visible={settleOpen}
        onRequestClose={() => setSettleOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Balance Paid / Settled</Text>
            <Text style={styles.modalHint}>
              Enter how much {isDriver ? driverName : supervisor?.name || "they"} returned. The amount and date
              are added to the history without touching earlier records.
            </Text>
            <TextInput
              testID="settle-amount"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              style={styles.input}
            />
            <TextInput
              testID="settle-note"
              placeholder="Note (optional)"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setSettleOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="settle-save"
                disabled={saving}
                onPress={submitSettle}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  saving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {saving ? "Saving…" : "Mark Settled"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit-row modal */}
      <Modal
        transparent
        animationType="fade"
        visible={!!editRow}
        onRequestClose={() => setEditRow(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalWrap}
        >
          <View style={styles.editCard}>
            <View style={styles.editHeadRow}>
              <Text style={styles.modalTitle}>Edit transaction</Text>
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
            <View style={styles.editChipRow}>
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
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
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
              style={styles.input}
            />

            <Text style={styles.editLbl}>Payment mode</Text>
            <View style={styles.editChipRow}>
              {["Cash", "UPI", "Bank", "Cheque", "Other"].map((m) => {
                const active = editMode.toLowerCase() === m.toLowerCase();
                return (
                  <Pressable
                    key={m}
                    testID={`edit-mode-${m.toLowerCase()}`}
                    onPress={() => setEditMode(active ? "" : m)}
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
                      ]}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.editLbl}>Date (YYYY-MM-DD)</Text>
            <TextInput
              testID="edit-date"
              value={editDate}
              onChangeText={setEditDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.editLbl}>Remarks (optional)</Text>
            <TextInput
              testID="edit-note"
              value={editNote}
              onChangeText={setEditNote}
              placeholder="e.g. Cash on hand"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <View style={styles.modalActions}>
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
                  editSaving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {editSaving ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Clear-day confirmation */}
      <Modal
        transparent
        animationType="fade"
        visible={!!clearDay}
        onRequestClose={() => setClearDay(null)}
      >
        <View style={styles.modalWrap}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="warning" size={28} color={colors.danger} />
            </View>
            <Text style={styles.confirmTitleCenter}>
              Clear day's transactions?
            </Text>
            <Text style={styles.confirmMsg}>
              Are you sure you want to clear all transactions for{" "}
              {clearDay ? formatDay(clearDay) : ""}? Only advances and
              settlements are cleared — trips and expenses stay intact.
            </Text>
            <View style={styles.modalActions}>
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
                  clearing && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {clearing ? "Clearing…" : "Clear day"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryCell}>
      <Text style={styles.summaryCellLabel}>{label}</Text>
      <Text style={styles.summaryCellValue}>{value}</Text>
    </View>
  );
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

// "2026-10-01" → "01-10-2026" for the Advance Payment section headings.
function formatSecDate(dayKey: string): string {
  const m = (dayKey || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dayKey;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function formatAdvDay(iso: string): string {  if (!iso || iso === "—") return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return String(d.getDate()).padStart(2, "0");
}
function formatAdvMon(iso: string): string {
  if (!iso || iso === "—") return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  summaryCard: {
    backgroundColor: colors.brandTertiary,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.md,
    gap: 6,
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  summaryAmt: {
    fontSize: 30,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginBottom: 4,
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 4,
  },
  summaryCell: {
    width: "50%",
    paddingVertical: 6,
  },
  summaryCellLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    opacity: 0.7,
  },
  summaryCellValue: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  actionBtnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  actionBtnSecondary: {
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  timelineTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginTop: 8,
    marginBottom: 8,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginTop: 8,
    marginBottom: 8,
  },
  sectionSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    marginTop: -2,
    letterSpacing: 0.2,
  },
  linkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  linkBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.2,
  },
  seeHistoryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    marginTop: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  seeHistoryText: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
  },
  emptyBox: {
    padding: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTxt: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  dayGroup: {
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    // Soft elevation so each date card feels like a stand-alone
    // thumbnail rather than a flat list section.
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  dayLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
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
  dayHeadPos: {
    // Light green header when the day's net is positive (money in).
    backgroundColor: "#DCFCE7",
  },
  dayHeadNeg: {
    // Light red header when the day's net is negative (money out).
    backgroundColor: "#FEE2E2",
  },
  dayTotal: {
    fontSize: 14,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  daySubRow: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: spacing.md,
    paddingTop: 8,
    paddingBottom: 4,
  },
  dayInSub: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.success,
  },
  dayOutSub: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.danger,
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
  rowNoTop: {
    borderTopWidth: 0,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotAdvance: {
    backgroundColor: colors.success,
  },
  dotSettle: {
    backgroundColor: colors.brandPrimary,
  },
  dotTrip: {
    backgroundColor: colors.warning,
  },
  dotExpense: {
    backgroundColor: colors.danger,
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
  rowAmtPos: {
    color: colors.success,
  },
  rowAmtNeg: {
    color: colors.danger,
  },
  modalWrap: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    padding: spacing.lg,
    justifyContent: "center",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  modalHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 17,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    backgroundColor: colors.background,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: 6,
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
  modalBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  // ── Advance Payment Details section ─────────────────────────────
  advCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
  },
  // ── Date-wise Advance Payment sections ─────────────────────────
  advSecCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  advSecHead: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    fontVariant: ["tabular-nums"],
  },
  advSecEmpty: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    paddingVertical: spacing.sm,
  },
  advSecItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  advSecItemTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  advSecItemLine: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  advSecItemAmt: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.danger,
    fontVariant: ["tabular-nums"],
  },
  advSecItemRem: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.brandPrimary,
    marginTop: 3,
    fontVariant: ["tabular-nums"],
  },
  advSecFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: spacing.sm,
    flexWrap: "wrap",
  },
  advSecActions: {
    flexDirection: "row",
    gap: 6,
  },
  advSecActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  advSecActionSettle: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  advSecActionEdit: {
    backgroundColor: colors.surface,
    borderColor: colors.brandPrimary,
  },
  advSecActionDelete: {
    backgroundColor: colors.surface,
    borderColor: colors.danger,
  },
  advSecActionTxt: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
    color: colors.onBrand,
  },
  advSecSettledBadge: {
    backgroundColor: "#DCFCE7",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  advSecSettledTxt: {
    color: "#166534",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  advSecRemainBadge: {
    backgroundColor: "#FEF3C7",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
  },
  advSecRemainTxt: {
    color: "#B45309",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
    fontVariant: ["tabular-nums"],
  },
  advSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 4,
  },
  advSummaryLbl: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  advSummaryAmt: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.success,
    fontVariant: ["tabular-nums"],
  },
  advEmpty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.md,
    gap: 6,
  },
  advEmptyTxt: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  advRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  advDateBox: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  advDateDay: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.brandPrimary,
    lineHeight: 18,
  },
  advDateMon: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
  },
  advLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  advNote: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 1,
  },
  advAmt: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.success,
    fontVariant: ["tabular-nums"],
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
  editLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 6,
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
  editChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  editChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  editChipActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  editChipTxt: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
  },
  editChipTxtActive: {
    color: "#FFFFFF",
  },
  modalBtnDanger: {
    backgroundColor: colors.danger,
  },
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
  confirmTitleCenter: {
    fontSize: 18,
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
