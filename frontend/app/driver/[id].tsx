import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  deleteDriver,
  formatCurrency,
  formatDate,
  listCustomers,
  listDrivers,
  listExpenses,
  listMaterials,
  listTrips,
  listVehicles,
} from "../../src/store";
import type {
  Customer,
  Driver,
  Expense,
  Material,
  Trip,
  Vehicle,
} from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { ActionSheet } from "../../src/ActionSheet";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { pickAvatarColor } from "../../src/CustomerCard";

export default function DriverDetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [driver, setDriver] = useState<Driver | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const [drivers, allTrips, allExpenses, allCustomers, allMaterials, allVehicles] =
      await Promise.all([
        listDrivers(),
        listTrips(),
        listExpenses(),
        listCustomers(),
        listMaterials(),
        listVehicles(),
      ]);
    const d = drivers.find((x) => x.id === id) || null;
    setDriver(d);
    setTrips(
      allTrips
        .filter((t) => t.driverId === id)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    );
    setExpenses(
      allExpenses
        .filter((e) => e.driverId === id)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    );
    setCustomers(allCustomers);
    setMaterials(allMaterials);
    setVehicles(allVehicles);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const stats = useMemo(() => {
    const revenue = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const exp = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { revenue, expenses: exp, profit: revenue - exp, tripCount: trips.length };
  }, [trips, expenses]);

  const custName = (cid?: string) =>
    customers.find((c) => c.id === cid)?.name || "Customer";
  const matName = (mid?: string) =>
    materials.find((m) => m.id === mid)?.name || "—";
  const vehNum = (vid?: string) =>
    vehicles.find((v) => v.id === vid)?.number || "";

  const avatar = pickAvatarColor(driver?.name || "?");

  const onDelete = async () => {
    if (!id) return;
    await deleteDriver(id);
    router.back();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={driver?.name || "Driver"}
        subtitle={driver?.phone || "Driver details"}
        right={
          <Pressable
            testID="driver-menu-btn"
            onPress={() => setMenuOpen(true)}
            style={styles.menuBtn}
            hitSlop={8}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color="#fff" />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
              <Text style={[styles.avatarText, { color: avatar.fg }]}>
                {(driver?.name || "?").charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{driver?.name || "Driver"}</Text>
              {driver?.phone ? (
                <Pressable
                  testID="driver-call-btn"
                  onPress={() => Linking.openURL(`tel:${driver.phone}`)}
                  hitSlop={6}
                  style={styles.callChip}
                >
                  <Ionicons name="call" size={14} color={colors.brandPrimary} />
                  <Text style={styles.callChipText}>{driver.phone}</Text>
                </Pressable>
              ) : (
                <Text style={styles.phoneMuted}>No phone on file</Text>
              )}
            </View>
          </View>

          <View style={styles.statsGrid}>
            <StatCell
              label="Trips"
              value={String(stats.tripCount)}
              tint={colors.brand}
              testID="driver-trip-count"
            />
            <View style={styles.vDiv} />
            <StatCell
              label="Revenue"
              value={formatCurrency(stats.revenue)}
              tint={colors.success}
              testID="driver-revenue"
            />
            <View style={styles.vDiv} />
            <StatCell
              label="Expenses"
              value={formatCurrency(stats.expenses)}
              tint={colors.error}
              testID="driver-expenses"
            />
          </View>

          <View
            style={[
              styles.profitPill,
              {
                backgroundColor:
                  stats.profit >= 0 ? colors.successBg : colors.errorBg,
              },
            ]}
          >
            <Text
              style={[
                styles.profitLabel,
                {
                  color: stats.profit >= 0 ? colors.success : colors.error,
                },
              ]}
            >
              {stats.profit >= 0 ? "PROFIT" : "LOSS"}
            </Text>
            <Text
              testID="driver-profit"
              style={[
                styles.profitValue,
                {
                  color: stats.profit >= 0 ? colors.success : colors.error,
                },
              ]}
            >
              {formatCurrency(Math.abs(stats.profit))}
            </Text>
          </View>
        </View>

        {/* Trips list */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Trips ({trips.length})</Text>
        </View>
        {trips.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              No trips assigned to this driver yet.
            </Text>
          </View>
        ) : (
          trips.map((t) => (
            <Pressable
              key={t.id}
              testID={`driver-trip-${t.id}`}
              onPress={() => router.push(`/customer/${t.customerId}`)}
              style={({ pressed }) => [
                styles.tripCard,
                pressed && { opacity: 0.9 },
              ]}
            >
              <View style={styles.tripTop}>
                <Text style={styles.tripCust}>{custName(t.customerId)}</Text>
                <Text style={styles.tripAmt}>{formatCurrency(t.amount)}</Text>
              </View>
              <Text style={styles.tripMeta}>
                {formatDate(t.date)} · {matName(t.materialId)}
                {vehNum(t.vehicleId) ? ` · ${vehNum(t.vehicleId)}` : ""}
              </Text>
            </Pressable>
          ))
        )}

        {/* Expenses list */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Expenses ({expenses.length})</Text>
        </View>
        {expenses.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No expenses logged for this driver.</Text>
          </View>
        ) : (
          expenses.map((e) => (
            <View key={e.id} style={styles.tripCard}>
              <View style={styles.tripTop}>
                <Text style={styles.tripCust}>{e.category || "Expense"}</Text>
                <Text style={[styles.tripAmt, { color: colors.error }]}>
                  {formatCurrency(e.amount)}
                </Text>
              </View>
              <Text style={styles.tripMeta}>
                {formatDate(e.date)}
                {e.note ? ` · ${e.note}` : ""}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      <ActionSheet
        testID="driver-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={driver?.name || "Driver"}
        subtitle="Actions"
        actions={[
          {
            key: "edit",
            label: "Edit Driver",
            icon: "✎",
            tone: "brand",
            testID: "driver-edit",
            onPress: () => id && router.push(`/add-driver?editId=${id}`),
          },
          {
            key: "delete",
            label: "Delete Driver",
            icon: "🗑",
            tone: "danger",
            testID: "driver-delete",
            onPress: () => setConfirmDel(true),
          },
        ]}
      />
      <ActionSheet
        testID="driver-confirm-delete"
        visible={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={`Delete ${driver?.name || "driver"}?`}
        subtitle="Trips remain, but this driver will no longer be linked."
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "driver-confirm-delete-btn",
            onPress: onDelete,
          },
        ]}
      />
    </View>
  );
}

function StatCell({
  label,
  value,
  tint,
  testID,
}: {
  label: string;
  value: string;
  tint: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text testID={testID} style={[styles.statValue, { color: tint }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  card: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.lg,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 26, fontWeight: "900" },
  name: { fontSize: 22, fontWeight: "900", color: colors.onSurface, letterSpacing: -0.3 },
  callChip: {
    marginTop: 6,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  callChipText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
  },
  phoneMuted: { fontSize: 12, color: colors.muted, marginTop: 2 },
  statsGrid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  vDiv: { width: 1, height: 40, backgroundColor: colors.divider, marginHorizontal: 4 },
  statLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 4,
    textAlign: "center",
  },
  profitPill: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  profitLabel: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  profitValue: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "900",
  },
  sectionHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  tripCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  tripTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tripCust: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  tripAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.error,
  },
  tripMeta: { marginTop: 4, fontSize: 12, color: colors.muted },
  emptyCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
  },
  emptyText: { color: colors.muted, fontSize: 13, textAlign: "center" },
});
