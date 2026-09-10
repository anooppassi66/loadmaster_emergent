import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { formatCurrency, listSupervisorBalanceCards } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";

/**
 * "Manage → Advances" screen. Lists every supervisor under the current
 * admin (or every supervisor tenant-wide for the Super Admin) with their
 * current advance snapshot. Tapping a card opens the full ledger.
 */
export default function SupervisorAdvancesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<
    Awaited<ReturnType<typeof listSupervisorBalanceCards>>
  >([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRows(await listSupervisorBalanceCards());
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const totals = rows.reduce(
    (acc, r) => ({
      advance: acc.advance + r.totalAdvance,
      expenses: acc.expenses + r.totalExpenses,
      settled: acc.settled + r.totalSettled,
      remaining: acc.remaining + r.remaining,
    }),
    { advance: 0, expenses: 0, settled: 0, remaining: 0 },
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Supervisor Advances"
        subtitle="Advance & expense balances"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <View style={styles.summaryCard} testID="advances-summary">
          <Text style={styles.summaryLbl}>Total Outstanding</Text>
          <Text
            style={[
              styles.summaryAmt,
              totals.remaining < 0 && { color: colors.danger },
            ]}
          >
            {formatCurrency(totals.remaining)}
          </Text>
          <View style={styles.summaryGrid}>
            <SummaryCell label="Given" value={formatCurrency(totals.advance)} />
            <SummaryCell label="Used" value={formatCurrency(totals.expenses)} />
            <SummaryCell label="Settled" value={formatCurrency(totals.settled)} />
          </View>
        </View>

        {rows.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No supervisors yet</Text>
            <Text style={styles.emptyText}>
              Add a supervisor from Manage → Users to start giving advances.
            </Text>
            <Pressable
              onPress={() => router.push("/users")}
              style={styles.emptyBtn}
            >
              <Text style={styles.emptyBtnText}>Manage Users</Text>
            </Pressable>
          </View>
        ) : (
          rows.map((b) => (
            <Pressable
              key={b.supervisorId}
              testID={`advance-card-${b.supervisorId}`}
              onPress={() =>
                router.push(`/supervisor-balance/${b.supervisorId}`)
              }
              style={({ pressed }) => [
                styles.card,
                b.remaining < 0
                  ? styles.cardDanger
                  : b.remaining === 0
                    ? styles.cardMuted
                    : styles.cardHealthy,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={styles.cardHeader}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {(b.supervisor.name || "?").slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {b.supervisor.name}
                  </Text>
                  <Text style={styles.role}>Supervisor</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </View>
              <View style={styles.cardBigRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.bigLbl}>Remaining balance</Text>
                  <Text
                    style={[
                      styles.bigAmt,
                      b.remaining < 0 && { color: colors.danger },
                    ]}
                  >
                    {formatCurrency(b.remaining)}
                  </Text>
                </View>
              </View>
              <View style={styles.grid}>
                <Cell label="Total Advance" value={formatCurrency(b.totalAdvance)} />
                <Cell label="Today" value={formatCurrency(b.todayExpenses)} />
                <Cell label="Total Used" value={formatCurrency(b.totalExpenses)} />
                <Cell label="Settled" value={formatCurrency(b.totalSettled)} />
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.summaryCellLbl}>{label}</Text>
      <Text style={styles.summaryCellVal}>{value}</Text>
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  summaryCard: {
    backgroundColor: colors.brandPrimary,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.md,
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: "900",
    color: "#DBEAFE",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  summaryAmt: {
    fontSize: 30,
    fontWeight: "900",
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
    marginTop: 4,
    marginBottom: 12,
  },
  summaryGrid: {
    flexDirection: "row",
    gap: spacing.md,
  },
  summaryCellLbl: {
    fontSize: 10,
    fontWeight: "800",
    color: "#DBEAFE",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  summaryCellVal: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  card: {
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  cardHealthy: {},
  cardMuted: {
    backgroundColor: colors.surfaceSecondary,
  },
  cardDanger: {
    borderColor: colors.danger,
    backgroundColor: "#FEE2E2",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontWeight: "900",
    color: colors.brandPrimary,
    fontSize: 15,
  },
  name: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
  },
  role: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  cardBigRow: {
    flexDirection: "row",
  },
  bigLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  bigAmt: {
    fontSize: 24,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  grid: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "50%",
    paddingVertical: 4,
  },
  cellLbl: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  cellVal: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: 4,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    marginBottom: 12,
  },
  emptyBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
});
