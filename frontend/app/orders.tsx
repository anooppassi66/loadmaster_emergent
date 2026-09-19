import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { useSyncedLoader } from "../src/sync";
import { autoMovePendingOrders, bulkConvertReadyDrafts, isOrderReadyForTrip, listOrders } from "../src/store";
import type { Order, OrderStatus } from "../src/types";
import { useToast } from "../src/Toast";

/**
 * Orders dashboard — top-level list with status tabs.
 *
 * Tabs: New Orders | Pending | Loading | Draft | Cancelled
 *
 * Each tab shows the count in the label. Tapping an order opens the
 * detail page where the user can act (Loading / Cancel / etc.). The
 * "pending" transition runs automatically on load so orders whose
 * `orderDate` is in the past bubble into the Pending tab without any
 * manual step.
 */

type TabDef = { key: OrderStatus; label: string; color: string };
const TABS: TabDef[] = [
  { key: "new", label: "New", color: "#2563EB" },
  { key: "pending", label: "Pending", color: "#F59E0B" },
  { key: "loading", label: "Loading", color: "#7C3AED" },
  { key: "draft", label: "Draft", color: "#64748B" },
  { key: "completed", label: "Completed", color: "#16A34A" },
  { key: "cancelled", label: "Cancelled", color: "#B91C1C" },
];

export default function OrdersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [active, setActive] = useState<OrderStatus>("new");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    // Sweep stale "new" orders into "pending" first so counts and lists
    // stay in sync with the wall clock. Cheap: single AsyncStorage
    // read + rewrite when anything actually changes.
    await autoMovePendingOrders();
    const list = await listOrders();
    setOrders(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<OrderStatus, number> = {
      new: 0,
      pending: 0,
      loading: 0,
      draft: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const o of orders) {
      if (c[o.status as OrderStatus] !== undefined) c[o.status as OrderStatus] += 1;
    }
    return c;
  }, [orders]);

  const filtered = useMemo(
    () => orders.filter((o) => o.status === active),
    [orders, active],
  );

  // Count of draft orders that already have DC No + Sale details filled
  // so a single "Complete Ready" tap can convert them all to trips.
  const readyDrafts = useMemo(
    () => (active === "draft" ? orders.filter((o) => o.status === "draft" && isOrderReadyForTrip(o)) : []),
    [orders, active],
  );

  const onBulkComplete = useCallback(async () => {
    if (readyDrafts.length === 0) return;
    if (
      typeof (globalThis as any).confirm === "function" &&
      !(globalThis as any).confirm(
        `Convert ${readyDrafts.length} ready draft(s) into trips?`,
      )
    ) {
      return;
    }
    try {
      const { converted, skipped } = await bulkConvertReadyDrafts();
      if (converted > 0) {
        toast.show(
          `${converted} draft(s) converted to trip${converted === 1 ? "" : "s"}.${skipped ? ` (${skipped} skipped)` : ""}`,
          "success",
        );
      } else {
        toast.show("No draft orders are ready to complete yet.", "info");
      }
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Bulk complete failed.", "error");
    }
  }, [readyDrafts.length, toast, load]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Orders"
        subtitle="Bookings, loading & cancellations"
        onBack={() => router.back()}
      />
      <View style={styles.tabsRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsInner}
        >
          {TABS.map((t) => {
            const isActive = active === t.key;
            return (
              <Pressable
                key={t.key}
                testID={`orders-tab-${t.key}`}
                onPress={() => setActive(t.key)}
                style={[
                  styles.tab,
                  isActive && { backgroundColor: t.color, borderColor: t.color },
                ]}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    isActive && { color: "#FFFFFF" },
                  ]}
                >
                  {t.label} ({counts[t.key]})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: insets.bottom + 120,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {active === "draft" && readyDrafts.length > 0 ? (
          <Pressable
            testID="orders-bulk-complete"
            onPress={onBulkComplete}
            style={({ pressed }) => [
              styles.bulkBanner,
              pressed && { opacity: 0.9 },
            ]}
          >
            <Ionicons name="rocket" size={20} color="#FFFFFF" />
            <View style={{ flex: 1 }}>
              <Text style={styles.bulkTitle}>
                Complete {readyDrafts.length} ready draft
                {readyDrafts.length === 1 ? "" : "s"}
              </Text>
              <Text style={styles.bulkHint}>
                Converts every draft with DC No + Sale details into a Trip.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
          </Pressable>
        ) : null}
        {filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="cube-outline" size={40} color={colors.muted} />
            <Text style={styles.emptyTitle}>
              No {TABS.find((t) => t.key === active)?.label} orders
            </Text>
            <Text style={styles.emptyHint}>
              {active === "new"
                ? "Tap the + button to create a new order."
                : `Orders will show up here when their status becomes "${TABS.find((t) => t.key === active)?.label}".`}
            </Text>
          </View>
        ) : (
          filtered.map((o) => <OrderCard key={o.id} order={o} onPress={() => router.push(`/order-detail/${o.id}`)} />)
        )}
      </ScrollView>

      {/* Floating "+ Create Order" button, mirroring the Add Trip FAB
          pattern used elsewhere in the app. */}
      <Pressable
        testID="orders-fab-create"
        onPress={() => router.push("/create-order")}
        style={({ pressed }) => [
          styles.fab,
          { bottom: insets.bottom + 24 },
          pressed && { transform: [{ scale: 0.96 }] },
        ]}
      >
        <Ionicons name="add" size={26} color="#FFFFFF" />
        <Text style={styles.fabText}>Create Order</Text>
      </Pressable>
    </View>
  );
}

// -----------------------------------------------------------------------
// Order Card
// -----------------------------------------------------------------------

function OrderCard({ order, onPress }: { order: Order; onPress: () => void }) {
  const statusColor =
    TABS.find((t) => t.key === (order.status as OrderStatus))?.color ||
    colors.muted;
  return (
    <Pressable
      testID={`order-card-${order.id}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        pressed && { opacity: 0.9 },
      ]}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.customer} numberOfLines={1}>
          {order.customerName || "-"}
        </Text>
        <View style={[styles.statusPill, { backgroundColor: statusColor }]}>
          <Text style={styles.statusText}>{order.status.toUpperCase()}</Text>
        </View>
      </View>
      <View style={styles.rowLine}>
        <Ionicons name="cube-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText}>{order.materialName || "-"}</Text>
      </View>
      <View style={styles.rowLine}>
        <Ionicons name="location-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText} numberOfLines={2}>
          {order.siteLocation || "—"}
        </Text>
      </View>
      <View style={styles.rowLine}>
        <Ionicons name="calendar-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText}>
          Order Date: {order.orderDate}
          {order.pendingSince ? `  ·  Pending Since: ${order.pendingSince}` : ""}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  tabsRow: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabsInner: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 8,
  },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: 8,
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  emptyCard: {
    marginTop: spacing.xl,
    alignItems: "center",
    padding: spacing.lg,
  },
  bulkBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#16A34A",
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  bulkTitle: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  bulkHint: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12,
    marginTop: 2,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 8,
  },
  emptyHint: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    marginTop: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 6,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  customer: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    flex: 1,
    paddingRight: 8,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  rowLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rowText: {
    fontSize: 13,
    color: colors.onSurface,
    flex: 1,
  },
  fab: {
    position: "absolute",
    right: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
  },
  fabText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
    letterSpacing: 0.3,
  },
});
