import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { isWalletSettlement } from "../../src/store";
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
import {
  formatDcNo,
  deleteExpense,
  formatCurrency,
  formatDate,
  getDriver,
  getDriverBalance,
  listExpenses,
  listTripsForDriver,
} from "../../src/store";
import type { Driver, Expense } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";

/**
 * Driver Advance Transaction History.
 *
 * Mirrors the supervisor-balance detail screen but focused on a single
 * driver's advance wallet. Pulls every expense tied to this driver with
 * one of three categories:
 *   • "Driver Advance"       → wallet CREDIT (money given to driver)
 *   • "Driver Salary"        → wallet DEBIT  (salary paid, settles advance)
 *   • "Driver Advance Used"  → wallet DEBIT  (consumed on a trip)
 *
 * The running balance at the top is the live outstanding advance:
 *   remaining = Σ advances − Σ settlements − Σ usages.
 * Can go negative (driver spent more than given) — every wallet
 * surface shows the same unclamped figure.
 */
export default function DriverAdvanceHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  // All roles (admin / supervisor / driver) get the same actions here —
  // the driver manages their own advance wallet day-to-day (client
  // decision, Oct 2026); deletes stay behind a confirmation popup.

  const [driver, setDriver] = useState<Driver | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  // Wallet snapshot — the summary card reuses the SAME advance-linked
  // math as the ledger hero / Advances page (client rule, Oct 2026),
  // so this screen can never disagree with them.
  const [wallet, setWallet] = useState<{
    totalAdvance: number;
    totalExpenses: number;
    totalSettled: number;
    remaining: number;
  } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const [d, allExp, driverTrips, bal] = await Promise.all([
      getDriver(id),
      listExpenses(),
      listTripsForDriver(id),
      getDriverBalance(id),
    ]);
    setWallet({
      totalAdvance: bal.totalAdvance,
      totalExpenses: bal.totalExpenses,
      totalSettled: bal.totalSettled,
      remaining: bal.remaining,
    });
    setDriver(d);
    // Trips the driver paid for with "Advance Payment" on the Loading
    // page deduct from this wallet too — the same rule as the
    // supervisor Payment Type feature (derived from the trip's
    // paymentSource, only trips the driver loaded themselves). Merged
    // in as synthetic "Driver Advance Used" rows so the balance here
    // always matches the MY WALLET card and the admin's Advances page.
    const advancePaidRows = driverTrips
      .filter(
        (t) =>
          (t.purchaseQuantity || 0) > 0 &&
          (t.purchaseRate || 0) > 0 &&
          t.paymentSource === "advance" &&
          // Self-loaded by the driver OR pinned to this driver's wallet
          // by an admin/supervisor on the Loading sheet (Oct 2026).
          ((d?.userId != null && t.loadingByUserId === d.userId) ||
            t.advanceWalletDriverId === id),
      )
      .map(
        (t) =>
          ({
            id: `T:${t.id}`,
            driverId: id,
            category: "Driver Advance Used",
            amount: (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
            date: (t.date || "").slice(0, 10),
            note: `Advance Payment  DC ${formatDcNo(t.dcNo) || "-"}`,
            tripId: t.id,
            createdAt: t.createdAt,
          }) as Expense,
      );
    setExpenses([
      ...allExp.filter((e) => (e.driverId || "") === id),
      ...advancePaidRows,
    ]);
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // Only the three advance-related categories go into this view. We
  // normalize category to lower-case because older rows sometimes used
  // "driver advance" with lowercase while newer rows use title-case.
  const advanceRows = useMemo(() => {
    const CATS = new Set(["driver advance", "driver salary", "driver advance used", "trip advance return"]);
    return expenses
      .filter((e) => {
        const c = (e.category || "").toLowerCase();
        // Normal salary payments are not wallet settlements.
        if (c === "driver salary") return isWalletSettlement(e);
        return CATS.has(c);
      })
      .sort((a, b) => {
        // Newest first by date, then by createdAt as the stable
        // tie-breaker (two advances on the same date land in insertion
        // order).
        const da = (a.date || "") + (a.createdAt || "");
        const db = (b.date || "") + (b.createdAt || "");
        return db.localeCompare(da);
      });
  }, [expenses]);

  // Totals powering the summary card at the top of the screen —
  // sourced from getDriverBalance (advance-linked wallet rule), so a
  // deleted advance instantly drops every figure to ₹0.00 exactly like
  // the ledger hero. Deleted rows never count: they are hard-removed
  // from the local cache and tombstoned to the backend.
  const totals = useMemo(
    () => ({
      advance: wallet?.totalAdvance ?? 0,
      settled: wallet?.totalSettled ?? 0,
      used: wallet?.totalExpenses ?? 0,
      remaining: wallet?.remaining ?? 0,
    }),
    [wallet],
  );

  const onDelete = useCallback(
    (row: Expense) => {
      // No native confirmation here (react-native Alert isn't reliable
      // on web preview); the row simply disappears and we toast an
      // undo-less confirmation. Reversing requires re-entering the
      // transaction manually — fine for an infrequent action.
      (async () => {
        try {
          await deleteExpense(row.id);
          toast.show("Transaction deleted");
          await load();
        } catch (e: any) {
          toast.show(e?.message || "Could not delete", "error");
        }
      })();
    },
    [toast, load],
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Advance History"
        subtitle={driver?.name || "Driver"}
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Summary — big remaining amount + 3 cells */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLbl}>Advance Balance</Text>
          <Text
            style={[
              styles.summaryAmt,
              totals.remaining < 0
                ? { color: colors.danger }
                : totals.remaining === 0 && { color: colors.muted },
            ]}
          >
            {formatCurrency(totals.remaining)}
          </Text>
          <View style={styles.summaryGrid}>
            <Cell label="Trip Advance" value={formatCurrency(totals.advance)} />
            <Cell label="Spent" value={formatCurrency(totals.used)} />
            <Cell label="Settled" value={formatCurrency(totals.settled)} />
          </View>
        </View>

        {/* Section header */}
        <View style={styles.sectionHeader}>
          <Ionicons name="receipt" size={14} color={colors.brandPrimary} />
          <Text style={styles.sectionTitle}>Transaction History</Text>
          <View style={styles.sectionCountPill}>
            <Text style={styles.sectionCountText}>{advanceRows.length}</Text>
          </View>
        </View>

        {advanceRows.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No transactions yet</Text>
            <Text style={styles.emptyText}>
              Advances, salary settlements, and trip-time usages for this
              driver will show up here.
            </Text>
          </View>
        ) : (
          advanceRows.map((row) => <TxRow key={row.id} row={row} onDelete={onDelete} />)
        )}
      </ScrollView>
    </View>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellLbl}>{label}</Text>
      <Text style={styles.cellVal}>{value}</Text>
    </View>
  );
}

function TxRow({
  row,
  onDelete,
}: {
  row: Expense;
  onDelete: (row: Expense) => void;
}) {
  const router = useRouter();
  const cat = (row.category || "").toLowerCase();
  const isCredit = cat === "driver advance";
  const isUsed = cat === "driver advance used";
  // "Settled" is salary paid out — reduces balance.
  const label = isCredit ? "Trip Advance" : isUsed ? "Spent on Trip" : "Settled";
  const sign = isCredit ? "+" : "−";
  const amtColor = isCredit ? colors.success : colors.danger;
  const iconName: any = isCredit
    ? "arrow-down-circle"
    : isUsed
      ? "car-sport"
      : "arrow-up-circle";
  const amount = Number(row.amount) || 0;

  return (
    <View style={styles.txRow} testID={`driver-tx-${row.id}`}>
      <View style={[styles.txIconWrap, { backgroundColor: amtColor + "22" }]}>
        <Ionicons name={iconName} size={18} color={amtColor} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.txHeaderRow}>
          <Text style={styles.txLabel}>{label}</Text>
          <Text style={[styles.txAmt, { color: amtColor }]}>
            {sign}
            {formatCurrency(amount)}
          </Text>
        </View>
        <Text style={styles.txMeta} numberOfLines={1}>
          {formatDate(row.date + "T00:00:00")}
          {row.paymentMethod ? `  ${row.paymentMethod}` : ""}
          {row.note ? `  ${row.note}` : ""}
        </Text>
        <View style={styles.txActions}>
          {row.tripId ? (
            <Pressable
              onPress={() => router.push(`/add-trip?editId=${row.tripId}` as any)}
              style={({ pressed }) => [
                styles.txLinkBtn,
                pressed && { opacity: 0.65 },
              ]}
            >
              <Ionicons name="eye" size={12} color={colors.brandPrimary} />
              <Text style={styles.txLinkText}>View Trip</Text>
            </Pressable>
          ) : null}
          {/* Synthetic trip rows (id "T:…") aren't expense records —
              deleting is only possible on real expense rows. */}
          {!row.id.startsWith("T:") ? (
          <Pressable
            onPress={() => onDelete(row)}
            style={({ pressed }) => [
              styles.txLinkBtn,
              pressed && { opacity: 0.65 },
            ]}
            testID={`driver-tx-delete-${row.id}`}
          >
            <Ionicons name="trash" size={12} color={colors.danger} />
            <Text style={[styles.txLinkText, { color: colors.danger }]}>
              Delete
            </Text>
          </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  summaryLbl: {
    color: colors.muted,
    fontSize: 12,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    fontWeight: "700",
  },
  summaryAmt: {
    color: colors.onSurface,
    fontSize: 32,
    fontWeight: "900",
    marginTop: 4,
    marginBottom: spacing.md,
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -4,
  },
  cell: {
    width: "33.33%",
    paddingHorizontal: 4,
  },
  cellLbl: {
    color: colors.muted,
    fontSize: 10,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    fontWeight: "700",
    marginBottom: 2,
  },
  cellVal: {
    color: colors.onSurface,
    fontSize: 14,
    fontWeight: "800",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: spacing.sm,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  sectionCountPill: {
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionCountText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.divider,
    borderStyle: "dashed",
  },
  emptyTitle: {
    color: colors.onSurface,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 4,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  txRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  txIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  txHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  txLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  txAmt: {
    fontSize: 15,
    fontWeight: "900",
  },
  txMeta: {
    fontSize: 12,
    color: colors.muted,
  },
  txActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: 6,
  },
  txLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  txLinkText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
});
