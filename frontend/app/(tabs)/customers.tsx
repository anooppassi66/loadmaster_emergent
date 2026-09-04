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
  deleteCustomer,
  formatCurrency,
  getAllCustomerBalances,
} from "../../src/store";
import type { CustomerBalance } from "../../src/store";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { Chip } from "../../src/ui";
import { ActionSheet } from "../../src/ActionSheet";

export default function CustomersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [rows, setRows] = useState<CustomerBalance[]>([]);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });

  const load = useCallback(async () => {
    const r = await getAllCustomerBalances();
    setRows(r.sort((a, b) => a.customer.name.localeCompare(b.customer.name)));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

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
        <Pressable
          testID="customers-add-btn"
          onPress={() => router.push("/add-customer")}
          style={styles.addBtn}
        >
          <Text style={styles.addBtnText}>+ Add</Text>
        </Pressable>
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
          <Pressable
            testID={`customer-row-${item.customer.id}`}
            onPress={() => router.push(`/customer/${item.customer.id}`)}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
          >
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {item.customer.name.charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.customer.name}</Text>
              <Text style={styles.sub}>
                {item.customer.phone || "No phone"} · {item.tripCount} trips
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text
                style={[
                  styles.amt,
                  { color: item.net >= 0 ? colors.error : colors.success },
                ]}
              >
                {formatCurrency(Math.abs(item.net))}
              </Text>
              <Chip
                label={item.net >= 0 ? "will give" : "advance"}
                tone={item.net >= 0 ? "danger" : "success"}
              />
            </View>
            <Pressable
              testID={`customer-more-${item.customer.id}`}
              onPress={(e) => {
                e.stopPropagation();
                setSheet({ open: true, row: item });
              }}
              hitSlop={8}
              style={styles.moreBtn}
            >
              <Text style={styles.moreBtnText}>⋯</Text>
            </Pressable>
          </Pressable>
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
            key: "delete",
            label: "Remove Customer",
            icon: "🗑",
            tone: "danger",
            testID: "customer-remove",
            onPress: () =>
              sheet.row && setConfirmDel({ open: true, row: sheet.row }),
          },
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
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.onBrandSecondary, fontWeight: "800" },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  amt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 4,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
    marginLeft: spacing.sm,
  },
  moreBtnText: {
    color: colors.onSurfaceSecondary,
    fontSize: 18,
    fontWeight: "800",
    marginTop: -6,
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
