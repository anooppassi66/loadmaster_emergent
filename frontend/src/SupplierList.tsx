import { SearchBar } from "./SearchBar";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { getSupplierLedger, listSuppliers } from "./store";
import type { Customer } from "./types";
import { colors, spacing } from "./theme";
import { useSafeAreaInsets } from "./safeArea";
import { useSyncedLoader } from "./sync";
import { EmptyScene } from "./HomeToday";
import { CustomerCard } from "./CustomerCard";
import { PartySummaryStrip } from "./PartySummaryStrip";
import { ActionSheet } from "./ActionSheet";
import { shortRs } from "./shortRs";

type Row = { s: Customer; toPay: number; lastSeen?: string };
type Chip = "all" | "to_pay" | "settled";
type Sort = "recent" | "highest" | "name";
const SORT_LABEL: Record<Sort, string> = { recent: "Most Recent", highest: "Highest Amount", name: "By Name (A-Z)" };

/** Parties → Suppliers: same structure as the Customers list (summary
 *  strip, chips, search + sort, shared party card). */
export function SupplierList() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [sortBy, setSortBy] = useState<Sort>("recent");
  const [sortOpen, setSortOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const sups = await listSuppliers();
    const withBal = await Promise.all(
      sups.map(async (s) => {
        const l = await getSupplierLedger(s.id);
        // Latest entry (created time, else its date) → Khatabook activity
        // time — same rule as customer cards. Compared as parsed times.
        const ms = (v: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v).getTime() || 0;
        const lastSeen = l.rows.reduce<string | undefined>((m, r) => {
          const v = r.createdAt || r.date;
          return v && (!m || ms(v) > ms(m)) ? v : m;
        }, undefined);
        return { s, toPay: l.toPay, lastSeen };
      }),
    );
    setRows(withBal);
    setLoaded(true);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    let list = t ? rows.filter((r) => r.s.name.toLowerCase().includes(t) || (r.s.phone || "").includes(t)) : rows.slice();
    if (chip === "to_pay") list = list.filter((r) => r.toPay > 0);
    else if (chip === "settled") list = list.filter((r) => Math.round(r.toPay) === 0);
    const ts = (r: Row) => new Date(r.lastSeen || r.s.createdAt || 0).getTime() || 0;
    list.sort((a, b) =>
      sortBy === "name"
        ? a.s.name.localeCompare(b.s.name)
        : sortBy === "highest"
          ? b.toPay - a.toPay
          : ts(b) - ts(a),
    );
    return list;
  }, [rows, q, chip, sortBy]);
  const total = rows.reduce((s, r) => s + Math.max(0, r.toPay), 0);
  const counts = {
    to_pay: rows.filter((r) => r.toPay > 0).length,
    settled: rows.filter((r) => Math.round(r.toPay) === 0).length,
  };

  return (
    <>
    <FlatList
      data={shown}
      keyExtractor={(r) => r.s.id}
      contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: insets.bottom + 140 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />
      }
      ListHeaderComponent={
        <View style={{ paddingBottom: spacing.md }}>
          <PartySummaryStrip
            testID="suppliers-summary"
            label="You'll Pay"
            amount={shortRs(total)}
            due={counts.to_pay}
            tone={colors.warningStrong}
            active={chip === "to_pay"}
            onPress={() => setChip((c) => (c === "to_pay" ? "all" : "to_pay"))}
          />
          <View style={styles.chipsRow} accessibilityRole="tablist">
            {([["all", "All"], ["to_pay", "To Pay"], ["settled", "Settled"]] as const).map(([k, label]) => {
              const on = chip === k;
              return (
                <Pressable
                  key={k}
                  testID={`suppliers-tab-${k}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setChip(k)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
                  {k !== "all" ? (
                    <View style={[styles.badge, on && styles.badgeOn]}>
                      <Text style={[styles.badgeText, on && styles.badgeTextOn]}>{counts[k]}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          <View style={styles.searchRow}>
            <SearchBar
              testID="suppliers-search"
              value={q}
              onChangeText={setQ}
              placeholder="Search suppliers"
              maxFontSizeMultiplier={1.2}
              style={{ flex: 1, minWidth: 0 }}
            />
            <Pressable
              testID="suppliers-sort-btn"
              onPress={() => setSortOpen(true)}
              accessibilityLabel="Sort"
              style={({ pressed }) => [styles.iconBtn, sortBy !== "recent" && styles.iconBtnOn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="swap-vertical" size={18} color={sortBy !== "recent" ? colors.brandPrimary : colors.onSurfaceSecondary} />
            </Pressable>
          </View>
        </View>
      }
      ListEmptyComponent={
        loaded ? (
          <EmptyScene
            title={q || chip !== "all" ? "No matching suppliers" : "No suppliers yet"}
            hint={q || chip !== "all" ? "Try another name, phone or filter" : "Add the quarries / plants you buy material from"}
          />
        ) : null
      }
      renderItem={({ item }) => (
        <CustomerCard
          testID={`supplier-row-${item.s.id}`}
          variant="supplier"
          name={item.s.name}
          phone={item.s.phone}
          photo={item.s.photo || undefined}
          net={item.toPay}
          lastSeen={item.lastSeen}
          onPress={() => router.push(`/supplier/${item.s.id}`)}
        />
      )}
    />
    <ActionSheet
      testID="suppliers-sort-sheet"
      visible={sortOpen}
      onClose={() => setSortOpen(false)}
      title="Sort by"
      subtitle={`Current: ${SORT_LABEL[sortBy]}`}
      actions={(Object.keys(SORT_LABEL) as Sort[]).map((k) => ({
        key: k,
        label: sortBy === k ? `${SORT_LABEL[k]} ✓` : SORT_LABEL[k],
        tone: (sortBy === k ? "brand" : "default") as "brand" | "default",
        testID: `suppliers-sort-${k}`,
        onPress: () => setSortBy(k),
      }))}
    />
    </>
  );
}

const styles = StyleSheet.create({
  chipsRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  chip: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  chipOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.brandPrimary, fontWeight: "700" },
  badge: { minWidth: 20, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: colors.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  badgeOn: { backgroundColor: colors.brandPrimary },
  badgeText: { fontSize: 11, fontWeight: "800", color: colors.onSurfaceSecondary },
  badgeTextOn: { color: colors.onBrand },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
});
