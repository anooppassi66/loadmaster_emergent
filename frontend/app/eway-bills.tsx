// E-Way Bills — one page for every issued GST invoice, grouped by
// E-Way Bill status (Zoho-style): Not Generated, Generated, Expired,
// Cancelled, Excluded. Tap a row to create / view its E-Way Bill.
import Ionicons from "@react-native-vector-icons/ionicons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { AppText as Text } from "../src/AppText";
import { ewbApplies, ewbInterState, ewbLimit, ewbStatus, formatEwbNo, setEwbRules, type EwbStatusKey } from "../src/ewayBill";
import { apiGetBusinessSettings } from "../src/api";
import { ScreenHeader } from "../src/ScreenHeader";
import { formatCurrency, formatDate, formatInvNo, getMyAdminScope, listQuotes } from "../src/store";
import { colors, radius, spacing } from "../src/theme";
import type { QuoteRecord } from "../src/types";

type Tab = "all" | "not_generated" | "generated" | "expired" | "cancelled" | "excluded";
const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "not_generated", label: "Not Generated" },
  { key: "generated", label: "Generated" },
  { key: "expired", label: "Expired" },
  { key: "cancelled", label: "Cancelled" },
  { key: "excluded", label: "Excluded" },
];

function tabOf(rec: QuoteRecord): Tab | null {
  const k: EwbStatusKey | undefined = ewbStatus(rec)?.key;
  if (k === "pending") return "not_generated";
  if (k === "not_required") return null;
  if (k === "active" || k === "expiring") return "generated";
  return (k as Tab) || null;
}

export default function EwayBillsScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<QuoteRecord[]>([]);
  const [tab, setTab] = useState<Tab>("not_generated");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setEwbRules((await apiGetBusinessSettings(await getMyAdminScope())) as any);
    } catch {
      /* offline — default ₹50,000 limits */
    }
    const list = await listQuotes({ includeVoid: false, includeDraft: false });
    setRows(list.filter(ewbApplies).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.number || "").localeCompare(a.number || "", undefined, { numeric: true })));
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const grouped = useMemo(() => {
    const g: Record<Tab, QuoteRecord[]> = { all: [], not_generated: [], generated: [], expired: [], cancelled: [], excluded: [] };
    for (const r of rows) {
      const t = tabOf(r);
      if (t) {
        g[t].push(r);
        g.all.push(r);
      }
    }
    return g;
  }, [rows]);
  const data = grouped[tab];

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="E-Way Bills"
        subtitle={`${grouped.not_generated.length} not generated · ${grouped.generated.length} generated`}
      />
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <Pressable key={t.key} testID={`ewbs-tab-${t.key}`} onPress={() => setTab(t.key)} style={[styles.tab, on && styles.tabOn]}>
                <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
                <View style={[styles.count, on && styles.countOn]}>
                  <Text style={[styles.countText, on && styles.countTextOn]}>{grouped[t.key].length}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <FlatList
        data={data}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 48 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty} testID="ewbs-empty">
            <Ionicons name="car-outline" size={36} color={colors.muted} />
            <Text style={styles.emptyText}>
              {tab === "not_generated" ? "No invoices waiting for an E-Way Bill" : `No ${TABS.find((t) => t.key === tab)?.label.toLowerCase()} E-Way Bills`}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const st = ewbStatus(item)!;
          const e = item.ewb;
          return (
            <Pressable testID={`ewbs-row-${item.id}`} onPress={() => router.push(`/eway-bill?invoiceId=${item.id}` as any)} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.invNo}>{formatInvNo(item.number)}</Text>
                <View style={[styles.chip, { backgroundColor: st.bg }]}>
                  <Ionicons name={st.icon as any} size={13} color={st.color} />
                  <Text style={[styles.chipText, { color: st.color }]}>{st.key === "pending" ? "Not Generated" : st.key === "active" || st.key === "expiring" ? (st.key === "expiring" ? "Generated · Expiring" : "Generated") : st.label.replace("EWB ", "")}</Text>
                </View>
              </View>
              <Text style={styles.cust} numberOfLines={1}>{item.billToLegalName || item.billToName}</Text>
              <View style={styles.rowBetween}>
                <Text style={styles.muted}>{formatDate(item.date + "T00:00:00")}</Text>
                <Text style={styles.amount}>{formatCurrency(item.total)}</Text>
              </View>
              {!e?.number ? (
                <Text style={styles.muted} testID={`ewbs-limit-${item.id}`}>
                  {ewbInterState(item) ? "Inter-State" : "Intra-State"} · limit {formatCurrency(ewbLimit(item))}
                </Text>
              ) : null}
              {e?.number ? (
                <View style={styles.ewbLine}>
                  <Text style={styles.ewbNo} numberOfLines={1}>EWB {formatEwbNo(e.number)}</Text>
                  <Text style={styles.muted} numberOfLines={1}>
                    {e.status === "cancelled" ? e.cancelReason || "Cancelled" : e.validUntil ? `Valid till ${formatDate(e.validUntil)}` : ""}
                    {e.vehicleNo ? ` · ${e.vehicleNo}` : ""}
                  </Text>
                </View>
              ) : tabOf(item) === "not_generated" ? (
                <View style={styles.ewbLine}>
                  <Text style={styles.cta}>Create E-Way Bill</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.brandPrimary} />
                </View>
              ) : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSecondary },
  tabs: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: 8 },
  tab: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, minHeight: 44, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tabOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  tabText: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  tabTextOn: { color: colors.onSurfaceInverse },
  count: { minWidth: 22, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: colors.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  countOn: { backgroundColor: colors.onSurfaceInverse },
  countText: { fontSize: 11, fontWeight: "800", color: colors.onSurfaceSecondary },
  countTextOn: { color: colors.brandPrimary },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: 4, marginBottom: spacing.sm },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  invNo: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary },
  cust: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  muted: { fontSize: 12, color: colors.muted, fontWeight: "600", flexShrink: 1 },
  amount: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  chipText: { fontSize: 11, fontWeight: "800" },
  ewbLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  ewbNo: { fontSize: 13, fontWeight: "800", color: colors.onSurface, letterSpacing: 0.3, flexShrink: 0 },
  cta: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  empty: { alignItems: "center", gap: 8, paddingVertical: 48 },
  emptyText: { fontSize: 13, fontWeight: "600", color: colors.muted, textAlign: "center" },
});
