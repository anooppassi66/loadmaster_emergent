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

  const grouped = useMemo(() => {
    if (!snapshot) return [] as { date: string; rows: SupervisorLedgerRow[] }[];
    const map = new Map<string, SupervisorLedgerRow[]>();
    for (const r of snapshot.rows) {
      const key = r.date || "—";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, rows]) => ({ date, rows }));
  }, [snapshot]);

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
      await addSupervisorSettlement(
        supervisorId,
        a,
        note.trim() || "Balance settled",
      );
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

        <View style={styles.actionsRow}>
          <Pressable
            testID="btn-add-advance"
            onPress={openAddAdvance}
            style={({ pressed }) => [
              styles.actionBtn,
              styles.actionBtnPrimary,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="add-circle" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>Add Advance</Text>
          </Pressable>
          <Pressable
            testID="btn-settle"
            onPress={openSettle}
            style={({ pressed }) => [
              styles.actionBtn,
              styles.actionBtnSecondary,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-done" size={16} color={colors.brandPrimary} />
            <Text style={[styles.actionBtnText, { color: colors.brandPrimary }]}>
              Balance Paid / Settled
            </Text>
          </Pressable>
        </View>

        <Text style={styles.timelineTitle}>Transaction History</Text>
        {grouped.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTxt}>
              No transactions yet. Start by recording an advance.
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
            return (
              <View key={g.date} style={styles.dayGroup}>
                <View style={styles.dayHead}>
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
                {g.rows.map((r) => (
                  <View key={r.id} style={styles.row} testID={`sup-row-${r.id}`}>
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
                ))}
              </View>
            );
          })
        )}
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
  },
  dayLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 6,
  },
  dayHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  dayTotal: {
    fontSize: 14,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  daySubRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 6,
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
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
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
});
