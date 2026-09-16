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
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  deleteCustomer,
  getAllCustomerBalances,
  signOut,
  updateCustomer,
} from "../../src/store";
import type { CustomerBalance } from "../../src/store";
import { colors, radius, spacing } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { CustomerCard } from "../../src/CustomerCard";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";

export default function CustomersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me, refresh: refreshAuth } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [rows, setRows] = useState<CustomerBalance[]>([]);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });

  const load = useCallback(async () => {
    const r = await getAllCustomerBalances();
    // Newest-created customer first — makes freshly added rows land at the top.
    setRows(
      r.sort((a, b) => {
        const ca = a.customer.createdAt || "";
        const cb = b.customer.createdAt || "";
        if (ca === cb) return a.customer.name.localeCompare(b.customer.name);
        return ca < cb ? 1 : -1;
      }),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Live multi-device sync: refetch whenever any device pushes a change
  // (new customer, updated follow-up flag, payment received, etc.).
  useSyncedLoader(load);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.customer.name.toLowerCase().includes(q) ||
        (r.customer.phone || "").toLowerCase().includes(q),
    );
  }, [rows, query]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Customers</Text>
        <View style={styles.headerActions}>
          {me ? (
            <Pressable
              testID="customers-followups-bell"
              onPress={() => router.push("/notifications")}
              style={({ pressed }) => [
                styles.iconAction,
                pressed && { opacity: 0.75 },
              ]}
              hitSlop={6}
            >
              <Ionicons
                name="notifications"
                size={20}
                color={colors.brandPrimary}
              />
              {rows.filter((c) => c.customer.followUp).length > 0 ? (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>
                    {rows.filter((c) => c.customer.followUp).length}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          ) : null}
          {me ? (
            <Pressable
              testID="customers-attendance-btn"
              onPress={() => router.push("/attendance")}
              style={({ pressed }) => [
                styles.iconAction,
                pressed && { opacity: 0.75 },
              ]}
              hitSlop={6}
            >
              <Ionicons
                name="calendar-outline"
                size={20}
                color={colors.brandPrimary}
              />
            </Pressable>
          ) : null}
          {!isSupervisor ? (
            <Pressable
              testID="customers-add-btn"
              onPress={() => router.push("/add-customer")}
              style={styles.addBtn}
            >
              <Text style={styles.addBtnText}>+ Add</Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="customers-logout-btn"
            onPress={async () => {
              await signOut();
              await refreshAuth();
              router.replace("/login");
            }}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconAction,
              pressed && { opacity: 0.75 },
            ]}
          >
            <Ionicons name="log-out-outline" size={20} color={colors.brand} />
          </Pressable>
        </View>
      </View>
      <View style={styles.searchWrap}>
        <TextInput
          testID="customers-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search customers"
          placeholderTextColor={colors.muted}
          style={styles.search}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.customer.id}
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.xl,
        }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No customers yet</Text>
            <Text style={styles.emptyText}>
              Add your first customer to start tracking business.
            </Text>
            <Pressable
              testID="customers-empty-add"
              onPress={() => router.push("/add-customer")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>+ New Customer</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item }) => (
          <CustomerCard
            testID={`customer-row-${item.customer.id}`}
            name={item.customer.name}
            phone={item.customer.phone}
            tripCount={item.tripCount}
            net={item.net}
            lastActivity={item.lastActivity}
            onPress={() => router.push(`/customer/${item.customer.id}`)}
            onMore={() => setSheet({ open: true, row: item })}
          />
        )}
      />

      <ActionSheet
        testID="customer-row-sheet"
        visible={sheet.open}
        onClose={() => setSheet({ open: false })}
        title={sheet.row?.customer.name}
        subtitle={sheet.row?.customer.phone || undefined}
        actions={[
          {
            key: "open",
            label: "Open Ledger",
            icon: "▤",
            tone: "brand",
            testID: "customer-open-ledger",
            onPress: () =>
              sheet.row && router.push(`/customer/${sheet.row.customer.id}`),
          },
          {
            key: "followup",
            label: sheet.row?.customer.followUp
              ? "Clear Follow-up Flag"
              : "Mark for Follow-up",
            icon: sheet.row?.customer.followUp ? "☆" : "★",
            tone: sheet.row?.customer.followUp ? "default" : "brand",
            testID: "customer-toggle-followup",
            onPress: async () => {
              if (!sheet.row) return;
              const c = sheet.row.customer;
              if (c.followUp) {
                // Already flagged → clear silently
                await updateCustomer(c.id, {
                  followUp: false,
                  followUpAt: null,
                  followUpNote: "",
                });
                await load();
              } else {
                // Not flagged → open ledger with the follow-up modal auto-opened
                router.push(`/customer/${c.id}?openFollowUp=1`);
              }
            },
          },
          ...(!isSupervisor
            ? [
                {
                  key: "edit",
                  label: "Edit Customer",
                  icon: "✎",
                  tone: "brand" as const,
                  testID: "customer-edit",
                  onPress: () =>
                    sheet.row &&
                    router.push(`/add-customer?editId=${sheet.row.customer.id}`),
                },
                {
                  key: "delete",
                  label: "Remove Customer",
                  icon: "🗑",
                  tone: "danger" as const,
                  testID: "customer-remove",
                  onPress: () =>
                    sheet.row && setConfirmDel({ open: true, row: sheet.row }),
                },
              ]
            : []),
        ]}
      />

      <ActionSheet
        testID="customer-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title={`Remove ${confirmDel.row?.customer.name || "customer"}?`}
        subtitle="This removes the customer along with every trip and payment. This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Remove",
            icon: "🗑",
            tone: "danger",
            testID: "customer-confirm-delete-btn",
            onPress: async () => {
              if (!confirmDel.row) return;
              await deleteCustomer(confirmDel.row.customer.id);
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
  title: { fontSize: 20, fontWeight: "900", color: colors.onSurface, letterSpacing: -0.3 },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconAction: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
    position: "relative",
  },
  bellBadge: {
    position: "absolute",
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.surface,
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    lineHeight: 10,
  },
  addBtn: {
    backgroundColor: colors.brand,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  addBtnText: { color: "#fff", fontWeight: "800", fontSize: 12 },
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
