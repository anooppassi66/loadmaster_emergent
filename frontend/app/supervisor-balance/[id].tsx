import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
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
  addSupervisorAdvance,
  addSupervisorSettlement,
  formatCurrency,
  getSupervisorBalance,
  getUserById,
} from "../../src/store";
import type {
  SupervisorLedgerRow,
} from "../../src/store";
import type { User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";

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
  const params = useLocalSearchParams<{ id: string }>();
  const supervisorId = params.id as string;

  const [supervisor, setSupervisor] = useState<User | null>(null);
  const [snapshot, setSnapshot] = useState<Awaited<
    ReturnType<typeof getSupervisorBalance>
  > | null>(null);
  const [addAdvanceOpen, setAddAdvanceOpen] = useState(false);
  const [settleOpen, setSettleOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!supervisorId) return;
    const [u, s] = await Promise.all([
      getUserById(supervisorId),
      getSupervisorBalance(supervisorId),
    ]);
    setSupervisor(u || null);
    setSnapshot(s);
  }, [supervisorId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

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

  const openAddAdvance = () => {
    setAmount("");
    setNote("");
    setAddAdvanceOpen(true);
  };
  const openSettle = () => {
    setAmount("");
    setNote("");
    setSettleOpen(true);
  };
  const submitAdvance = async () => {
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      toast.show("Enter a valid amount");
      return;
    }
    setSaving(true);
    try {
      await addSupervisorAdvance(supervisorId, a, note.trim() || undefined);
      toast.show(`Advance of ${formatCurrency(a)} recorded`);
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
      await addSupervisorSettlement(supervisorId, a, {
        note: note.trim() || "Balance settled",
      });
      toast.show(`Settled ${formatCurrency(a)}`);
      setSettleOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (!supervisor || !snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ScreenHeader title="Supervisor Balance" onBack={() => router.back()} />
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTxt}>Loading…</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={supervisor.name}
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
              router.push(`/supervisor-advance-history/${supervisorId}`)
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
                  <Text
                    style={[
                      styles.dayTotal,
                      dayTotal < 0 ? styles.rowAmtNeg : styles.rowAmtPos,
                    ]}
                  >
                    {dayTotal >= 0 ? "+" : "−"}
                    {formatCurrency(Math.abs(dayTotal))}
                  </Text>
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
            router.push(`/supervisor-transaction-history/${supervisorId}`)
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
              Hand cash to {supervisor.name}. It will be added to their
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
              Enter how much {supervisor.name} returned. The amount and date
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

function formatAdvDay(iso: string): string {
  if (!iso || iso === "—") return "—";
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
});
