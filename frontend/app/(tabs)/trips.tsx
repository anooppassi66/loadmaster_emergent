import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  deleteTrip,
  formatCurrency,
  formatDate,
  listCustomers,
  listDrivers,
  listMaterials,
  listTrips,
  listVehicles,
} from "../../src/store";
import type { Customer, Driver, Material, Trip, Vehicle } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { Chip } from "../../src/ui";
import { ActionSheet } from "../../src/ActionSheet";

export default function TripsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [query, setQuery] = useState("");
  const [rowSheet, setRowSheet] = useState<{ open: boolean; trip?: Trip }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; trip?: Trip }>({ open: false });

  const load = useCallback(async () => {
    const [t, c, m, v, dr] = await Promise.all([
      listTrips(),
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
    ]);
    setTrips(t.sort((a, b) => (a.date < b.date ? 1 : -1)));
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return trips;
    return trips.filter((t) => {
      const cust = customers.find((c) => c.id === t.customerId);
      const mat = materials.find((m) => m.id === t.materialId);
      const veh = vehicles.find((v) => v.id === t.vehicleId);
      const drv = drivers.find((d) => d.id === t.driverId);
      return (
        (cust?.name || "").toLowerCase().includes(q) ||
        (mat?.name || "").toLowerCase().includes(q) ||
        (veh?.number || "").toLowerCase().includes(q) ||
        (drv?.name || "").toLowerCase().includes(q) ||
        t.dcNo.toLowerCase().includes(q)
      );
    });
  }, [query, trips, customers, materials, vehicles, drivers]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>All Trips</Text>
        <Pressable
          testID="trips-add-btn"
          onPress={() => router.push("/add-trip")}
          style={styles.addBtn}
        >
          <Text style={styles.addBtnText}>+ Add</Text>
        </Pressable>
      </View>
      <View style={styles.searchWrap}>
        <TextInput
          testID="trips-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search customer / DC / material / vehicle / driver"
          placeholderTextColor={colors.muted}
          style={styles.search}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.xl,
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No trips yet</Text>
            <Text style={styles.emptyText}>
              Log your first delivery to start building the ledger.
            </Text>
            <Pressable
              testID="trips-empty-add"
              onPress={() => router.push("/add-trip")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>+ Add First Trip</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => {
          const cust = customers.find((c) => c.id === item.customerId);
          const mat = materials.find((m) => m.id === item.materialId);
          const veh = vehicles.find((v) => v.id === item.vehicleId);
          const drv = drivers.find((d) => d.id === item.driverId);
          return (
            <Pressable
              testID={`trip-row-${item.id}`}
              onPress={() => setRowSheet({ open: true, trip: item })}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.rowTop}>
                <Text style={styles.custName}>{cust?.name || "Unknown"}</Text>
                <Text style={styles.amount}>{formatCurrency(item.amount)}</Text>
              </View>
              <View style={styles.rowMid}>
                <Text style={styles.meta}>{formatDate(item.date)}</Text>
                {item.dcNo ? (
                  <Text style={styles.metaPill}>DC {item.dcNo}</Text>
                ) : null}
              </View>
              <View style={styles.rowBottom}>
                <Chip label={mat?.name || "Material"} tone="brand" />
                <Chip label={`Qty ${item.quantity}`} tone="neutral" />
                <Chip label={`₹${item.rate}`} tone="neutral" />
                {veh ? <Chip label={veh.number} tone="info" /> : null}
                {drv ? <Chip label={`👤 ${drv.name}`} tone="success" /> : null}
              </View>
            </Pressable>
          );
        }}
      />

      <ActionSheet
        testID="trip-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={rowSheet.trip ? formatCurrency(rowSheet.trip.amount) : "Trip"}
        subtitle={
          rowSheet.trip
            ? `${customers.find((c) => c.id === rowSheet.trip!.customerId)?.name || "Customer"} · ${formatDate(rowSheet.trip.date)}`
            : undefined
        }
        actions={[
          {
            key: "open",
            label: "Open Customer Ledger",
            icon: "▤",
            tone: "brand",
            testID: "trip-open-ledger",
            onPress: () =>
              rowSheet.trip &&
              router.push(`/customer/${rowSheet.trip.customerId}`),
          },
          {
            key: "edit",
            label: "Edit Trip",
            icon: "✎",
            tone: "brand",
            testID: "trip-edit",
            onPress: () =>
              rowSheet.trip && router.push(`/add-trip?editId=${rowSheet.trip.id}`),
          },
          {
            key: "delete",
            label: "Delete Trip",
            icon: "🗑",
            tone: "danger",
            testID: "trip-delete",
            onPress: () =>
              rowSheet.trip && setConfirmDel({ open: true, trip: rowSheet.trip }),
          },
        ]}
      />

      <ActionSheet
        testID="trip-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title="Delete this trip?"
        subtitle="This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Delete Trip",
            icon: "🗑",
            tone: "danger",
            testID: "trip-confirm-delete-btn",
            onPress: async () => {
              if (!confirmDel.trip) return;
              await deleteTrip(confirmDel.trip.id);
              await load();
            },
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  addBtn: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  addBtnText: { color: "#fff", fontWeight: "700" },
  searchWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  search: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 14,
    color: colors.onSurface,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  custName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  amount: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.error,
  },
  rowMid: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 4,
  },
  meta: { fontSize: 12, color: colors.muted },
  metaPill: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  metaDot: { color: colors.muted, marginHorizontal: 4 },
  rowBottom: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  empty: { padding: spacing.xl, alignItems: "center" },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  emptyText: {
    color: colors.muted,
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
    textAlign: "center",
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "700" },
});
