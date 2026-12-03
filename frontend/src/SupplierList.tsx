import { SearchBar } from "./SearchBar";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { getSupplierLedger, listSuppliers } from "./store";
import type { Customer } from "./types";
import { colors, spacing } from "./theme";
import { useSafeAreaInsets } from "./safeArea";
import { useSyncedLoader } from "./sync";
import { EmptyScene } from "./HomeToday";
import { CustomerCard } from "./CustomerCard";
import { PartySummaryStrip } from "./PartySummaryStrip";
import { AppliedChips, FilterButton, PartyFilterSheet } from "./PartyFilterSheet";
import { SiteSkyline } from "./SiteSkyline";
import { shortRs } from "./shortRs";

type Row = { s: Customer; toPay: number; lastSeen?: string };
type Chip = "all" | "to_pay" | "settled";
type Sort = "recent" | "highest" | "name";
const SORT_LABEL: Record<Sort, string> = { recent: "Most Recent", highest: "Highest Amount", name: "By Name (A-Z)" };
const CHIP_LABEL: Record<Chip, string> = { all: "All", to_pay: "To Pay", settled: "Settled" };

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
    if (chip === "to_pay") list = list.filter((r) => Math.round(r.toPay) > 0);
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
    to_pay: rows.filter((r) => Math.round(r.toPay) > 0).length,
    settled: rows.filter((r) => Math.round(r.toPay) === 0).length,
  };
  const applied = [
    chip !== "all" ? { key: "bal", label: CHIP_LABEL[chip], onClear: () => setChip("all"), testID: "suppliers-chip-balance" } : null,
    sortBy !== "recent" ? { key: "sort", label: SORT_LABEL[sortBy], onClear: () => setSortBy("recent"), testID: "suppliers-clear-sort" } : null,
  ].filter((c): c is NonNullable<typeof c> => !!c);

  return (
    <>
    <FlatList
      data={shown}
      keyExtractor={(r) => r.s.id}
      ListFooterComponentStyle={{ flexGrow: 1, justifyContent: "flex-end" }}
      contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: shown.length ? 0 : insets.bottom + 40 }}
      ListFooterComponent={shown.length ? <SiteSkyline animated={false} height={110} style={{ marginHorizontal: -spacing.lg, marginTop: spacing.lg }} /> : null}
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
          <View style={styles.searchRow}>
            <SearchBar
              testID="suppliers-search"
              value={q}
              onChangeText={setQ}
              placeholder="Search suppliers"
              maxFontSizeMultiplier={1.2}
              style={{ flex: 1, minWidth: 0 }}
            />
            <FilterButton testID="suppliers-filter-btn" active={applied.length} onPress={() => setSortOpen(true)} />
          </View>
          <AppliedChips chips={applied} onReset={() => { setChip("all"); setSortBy("recent"); }} />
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
          swipeActions
        />
      )}
    />
    <PartyFilterSheet
      testID="suppliers-sort-sheet"
      visible={sortOpen}
      onClose={() => setSortOpen(false)}
      resultCount={shown.length}
      onReset={() => { setChip("all"); setSortBy("recent"); }}
      groups={[
        {
          title: "Sort by",
          options: (Object.keys(SORT_LABEL) as Sort[]).map((k) => ({
            key: k, label: SORT_LABEL[k], on: sortBy === k, onPress: () => setSortBy(k), testID: `suppliers-sort-${k}`,
          })),
        },
        {
          title: "Balance",
          options: (Object.keys(CHIP_LABEL) as Chip[]).map((k) => ({
            key: k,
            label: k === "all" ? CHIP_LABEL[k] : `${CHIP_LABEL[k]} (${counts[k]})`,
            on: chip === k,
            onPress: () => setChip(k),
            testID: `suppliers-tab-${k}`,
          })),
        },
      ]}
    />
    </>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
