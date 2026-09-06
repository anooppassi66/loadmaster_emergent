import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  SectionList,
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
import { BillPhotoPreview } from "../../src/BillPhotoPreview";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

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
  const [billPreview, setBillPreview] = useState<string | undefined>(undefined);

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
      // Month/year matching helpers based on trip.date (YYYY-MM-DD)
      const dateStr = t.date || "";
      const yr = dateStr.slice(0, 4);
      const moNum = dateStr.slice(5, 7); // "09"
      const moIdx = Number(moNum) - 1;
      const monthFull =
        moIdx >= 0 && moIdx < 12 ? MONTHS[moIdx].toLowerCase() : "";
      const monthShort = monthFull ? monthFull.slice(0, 3) : "";
      const monthYearFull = monthFull ? `${monthFull} ${yr}` : "";
      const monthYearShort = monthShort ? `${monthShort} ${yr}` : "";
      const numericMy = moNum && yr ? `${moNum}-${yr}` : "";
      const numericMySlash = moNum && yr ? `${moNum}/${yr}` : "";
      return (
        (cust?.name || "").toLowerCase().includes(q) ||
        (mat?.name || "").toLowerCase().includes(q) ||
        (veh?.number || "").toLowerCase().includes(q) ||
        (drv?.name || "").toLowerCase().includes(q) ||
        t.dcNo.toLowerCase().includes(q) ||
        formatDate(t.date).toLowerCase().includes(q) ||
        monthFull.includes(q) ||
        monthShort.includes(q) ||
        monthYearFull.includes(q) ||
        monthYearShort.includes(q) ||
        numericMy.includes(q) ||
        numericMySlash.includes(q) ||
        yr.includes(q)
      );
    });
  }, [query, trips, customers, materials, vehicles, drivers]);

  const sections = useMemo(() => {
    // Group by YYYY-MM, sorted newest first.
    const byMonth = new Map<string, Trip[]>();
    for (const t of filtered) {
      const key = (t.date || "").slice(0, 7); // YYYY-MM
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key)!.push(t);
    }
    const keys = Array.from(byMonth.keys()).sort((a, b) => (a < b ? 1 : -1));
    return keys.map((k) => {
      const items = byMonth.get(k)!;
      const total = items.reduce((s, t) => s + t.amount, 0);
      const [yr, mo] = k.split("-");
      const label = k
        ? `${MONTHS[Math.max(0, Math.min(11, Number(mo) - 1))]} ${yr}`
        : "Unscheduled";
      return { key: k, title: label, total, data: items };
    });
  }, [filtered]);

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
          placeholder="Search customer / DC / material / vehicle / month"
          placeholderTextColor={colors.muted}
          style={styles.search}
        />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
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
        renderSectionHeader={({ section }) => {
          const s = section as any;
          const loads = s.data?.length || 0;
          return (
            <View style={styles.sectionHeader} testID={`trips-section-${s.key}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>{s.title}</Text>
                <Text style={styles.sectionSub}>
                  {loads} {loads === 1 ? "load" : "loads"}
                </Text>
              </View>
              <Text style={styles.sectionTotal}>
                {formatCurrency(s.total)}
              </Text>
            </View>
          );
        }}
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
              {item.billPhoto ? (
                <Pressable
                  testID={`trip-view-bill-${item.id}`}
                  onPress={() => setBillPreview(item.billPhoto)}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.viewBillBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.viewBillIcon}>📄</Text>
                  <Text style={styles.viewBillText}>View Bill</Text>
                </Pressable>
              ) : null}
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

      <BillPhotoPreview
        testID="trips-bill-preview"
        uri={billPreview}
        visible={!!billPreview}
        onClose={() => setBillPreview(undefined)}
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
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  sectionSub: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sectionTotal: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.brand,
  },
  viewBillBtn: {
    marginTop: spacing.sm,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  viewBillIcon: { fontSize: 14 },
  viewBillText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.4,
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
