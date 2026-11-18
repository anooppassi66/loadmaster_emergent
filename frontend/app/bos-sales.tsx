// BOS Sales — every Non-GST sale behind the Home "BOS Sales" box: issued
// Bills of Supply plus Non-GST customers' trips not yet billed on any
// document. Same source as the box, so the totals always match.
import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { AppText as Text } from "../src/AppText";
import { ListSkeleton } from "../src/ListSkeleton";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { formatCurrency, formatDate, formatInvNo, getHomeSales } from "../src/store";
import type { BosSaleRow } from "../src/store";
import { colors, monoFont, radius, spacing } from "../src/theme";

export default function BosSalesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<BosSaleRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRows((await getHomeSales()).bosRows);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const list = rows || [];
  const total = list.reduce((a, r) => a + r.amount, 0);
  const bills = list.filter((r) => r.kind === "bos");
  const trips = list.filter((r) => r.kind === "trip");
  const sum = (xs: BosSaleRow[]) => xs.reduce((a, r) => a + r.amount, 0);

  return (
    <View style={styles.root}>
      <ScreenHeader title="BOS Sales" subtitle="Non-GST sales" testID="bos-sales-header" />
      {rows === null ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(r) => `${r.kind}-${r.id}`}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                setRefreshing(false);
              }}
              tintColor={colors.brand}
            />
          }
          ListHeaderComponent={
            <View style={styles.summary} testID="bos-sales-total">
              <Text style={styles.summaryLbl}>Total BOS Sales</Text>
              <Text style={styles.summaryAmt}>{formatCurrency(total)}</Text>
              <View style={styles.splitRow}>
                <Text style={styles.splitTxt} testID="bos-sales-bills-sum">
                  Bills of Supply ({bills.length}): {formatCurrency(sum(bills))}
                </Text>
                <Text style={styles.splitTxt} testID="bos-sales-trips-sum">
                  Non-GST Trips ({trips.length}): {formatCurrency(sum(trips))}
                </Text>
              </View>
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty} testID="bos-sales-empty">
              <Ionicons name="receipt-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>No Non-GST sales yet</Text>
            </View>
          }
          renderItem={({ item: r }) => (
            <Pressable
              testID={`bos-sale-${r.kind}-${r.id}`}
              onPress={() => (r.customerId ? router.push(`/customer/${r.customerId}`) : router.push("/invoices?kind=bos"))}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.icon}>
                <Ionicons name={r.kind === "bos" ? "document-text-outline" : "car-outline"} size={18} color={colors.brand} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name} numberOfLines={1}>{r.customerName}</Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {r.date ? formatDate(r.date.length <= 10 ? r.date + "T00:00:00" : r.date) : "—"} ·{" "}
                  {r.kind === "bos" ? `BOS ${formatInvNo(r.label)}` : `Trip · ${r.label}`}
                </Text>
              </View>
              <Text style={styles.amt}>{formatCurrency(r.amount)}</Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  summary: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  summaryLbl: { fontSize: 13, color: colors.onSurfaceSecondary, fontWeight: "500" },
  summaryAmt: { fontSize: 24, fontWeight: "700", color: colors.onSurface, fontFamily: monoFont, marginTop: 4 },
  splitRow: { marginTop: spacing.sm, gap: 2 },
  splitTxt: { fontSize: 12, color: colors.muted },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  name: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  amt: { fontSize: 14, fontWeight: "700", color: colors.onSurface, fontFamily: monoFont },
  empty: { alignItems: "center", padding: spacing.xl, gap: spacing.sm },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
});
