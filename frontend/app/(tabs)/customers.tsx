import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Linking,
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
        renderItem={({ item }) => {
          const positive = item.net >= 0;
          return (
            <Pressable
              testID={`customer-row-${item.customer.id}`}
              onPress={() => router.push(`/customer/${item.customer.id}`)}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
            >
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {item.customer.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.customer.name}
                  </Text>
                  {item.customer.phone ? (
                    <Pressable
                      testID={`customer-call-${item.customer.id}`}
                      onPress={(e) => {
                        e.stopPropagation();
                        Linking.openURL(`tel:${item.customer.phone}`);
                      }}
                      hitSlop={6}
                    >
                      <Text style={styles.phoneLink}>📞 {item.customer.phone}</Text>
                    </Pressable>
                  ) : (
                    <Text style={styles.sub}>No phone on file</Text>
                  )}
                  {item.customer.address ? (
                    <Text style={styles.sub} numberOfLines={1}>
                      📍 {item.customer.address}
                    </Text>
                  ) : null}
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
              </View>
              <View style={styles.cardBottom}>
                <View style={styles.tripPill}>
                  <Text style={styles.tripPillValue}>{item.tripCount}</Text>
                  <Text style={styles.tripPillLabel}>
                    {item.tripCount === 1 ? "trip" : "trips"}
                  </Text>
                </View>
                <View
                  style={[
                    styles.balancePill,
                    {
                      backgroundColor: positive ? colors.errorBg : colors.successBg,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.balanceLabel,
                      { color: positive ? colors.error : colors.success },
                    ]}
                  >
                    {positive ? "will give" : "advance"}
                  </Text>
                  <Text
                    style={[
                      styles.balanceValue,
                      { color: positive ? colors.error : colors.success },
                    ]}
                  >
                    {formatCurrency(Math.abs(item.net))}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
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
            key: "edit",
            label: "Edit Customer",
            icon: "✎",
            tone: "brand",
            testID: "customer-edit",
            onPress: () =>
              sheet.row && router.push(`/add-customer?editId=${sheet.row.customer.id}`),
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
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  cardBottom: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#FFFFFF", fontWeight: "800", fontSize: 18 },
  name: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  phoneLink: {
    fontSize: 12,
    color: colors.brandPrimary,
    fontWeight: "700",
    marginTop: 2,
  },
  tripPill: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  tripPillValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.brand,
  },
  tripPillLabel: {
    fontSize: 11,
    color: colors.brand,
    fontWeight: "700",
  },
  balancePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  balanceLabel: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  balanceValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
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
