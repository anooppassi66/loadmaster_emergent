import { SearchBar } from "../../src/SearchBar";
import { useDarkStatusBar } from "../../src/useDarkStatusBar";
import { shortRs } from "../../src/shortRs";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { PrimaryFab, useFabCollapse } from "../../src/PrimaryFab";
import { SupplierList } from "../../src/SupplierList";
import { SegmentTabs } from "../../src/SegmentTabs";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  getAllCustomerBalances,
  listSuppliers,
} from "../../src/store";
import { isGstCustomer } from "../../src/CustomerDetailsCard";
import type { CustomerBalance } from "../../src/store";
import { colors, radius, spacing } from "../../src/theme";
import { AppliedChips, FilterButton, PartyFilterSheet } from "../../src/PartyFilterSheet";
import type { FilterGroup } from "../../src/PartyFilterSheet";
import { PartySummaryStrip } from "../../src/PartySummaryStrip";
import { SiteSkyline } from "../../src/SiteSkyline";
import { CustomerCard } from "../../src/CustomerCard";
import { CustomerRowMenu } from "../../src/CustomerRowMenu";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";

export default function CustomersScreen() {
  const [party, setParty] = useState<"customers" | "suppliers">("customers");
  const [supCount, setSupCount] = useState(0);
  // Refresh on tab switch AND on screen focus (e.g. back from a deleted supplier).
  useFocusEffect(
    useCallback(() => {
      listSuppliers().then((l) => setSupCount(l.length)).catch(() => {});
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [party]),
  );
  const insets = useSafeAreaInsets();
  useDarkStatusBar();
  const router = useRouter();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const fab = useFabCollapse();
  const [rows, setRows] = useState<CustomerBalance[]>([]);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
  // Sort + Filter UI state — bottom sheets, one open at a time.
  type SortKey = "recent" | "oldest" | "name" | "highest" | "least";
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [filterOpen, setFilterOpen] = useState(false);
  // Filter dimensions — each is independent. `null`/"all" mean off.
  const [filterBalance, setFilterBalance] = useState<
    "all" | "owes" | "advance" | "settled"
  >("all");
  const [filterFollowUp, setFilterFollowUp] = useState<"all" | "flagged">(
    "all",
  );
  const [filterActivity, setFilterActivity] = useState<
    "all" | "active" | "inactive"
  >("all");
  // GST dimension: all customers / only GST customers (GSTIN on file) /
  // only GST customers with uninvoiced trips ("GST Pending" badge).
  const [filterGst, setFilterGst] = useState<"all" | "gst_pending">("all");
  // Top tabs — All / GST / Non-GST (same customer-type rule as Home).
  const [tab, setTab] = useState<"all" | "gst" | "non_gst">("all");
  // Home summary boxes open a specific tab via ?tab=all|gst|non_gst.
  // ?party=suppliers (Home "You'll Pay" strip) opens the Suppliers tab.
  const { tab: tabParam, t: tabNonce, party: partyParam } = useLocalSearchParams<{ tab?: string; t?: string; party?: string }>();
  useEffect(() => {
    if (tabParam === "all" || tabParam === "gst" || tabParam === "non_gst") {
      // Fresh view: a Home tap shows exactly that type, not stacked on
      // whatever filters were left applied earlier.
      setFilterBalance("all");
      setFilterFollowUp("all");
      setFilterActivity("all");
      setFilterGst("all");
      setSortBy("recent");
      setTab(tabParam);
      setParty("customers");
    }
    if (partyParam === "suppliers") setParty("suppliers");
  }, [tabParam, tabNonce, partyParam]);

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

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
    setFirstLoadDone(true);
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
    let list = q
      ? rows.filter(
          (r) =>
            r.customer.name.toLowerCase().includes(q) ||
            (r.customer.ledgerName || "").toLowerCase().includes(q) ||
            (r.customer.phone || "").toLowerCase().includes(q),
        )
      : rows.slice();
    // ── Filter by ──────────────────────────────────────────────────
    if (filterBalance !== "all") {
      list = list.filter((r) => {
        // Same rounding as the card's "Settled" label.
        const n = Math.round(r.net);
        if (filterBalance === "owes") return n > 0;
        if (filterBalance === "advance") return n < 0;
        return n === 0;
      });
    }
    if (filterFollowUp === "flagged") {
      list = list.filter((r) => r.customer.followUp);
    }
    if (filterActivity === "active") {
      list = list.filter(
        (r) => (r.tripCount || 0) + (r.invoiceCount || 0) > 0,
      );
    } else if (filterActivity === "inactive") {
      list = list.filter(
        (r) => (r.tripCount || 0) + (r.invoiceCount || 0) === 0,
      );
    }
    if (tab === "gst") list = list.filter((r) => isGstCustomer(r.customer));
    else if (tab === "non_gst") list = list.filter((r) => !isGstCustomer(r.customer));
    if (filterGst === "gst_pending") {
      // Same rule as the card's "N GST Pending" badge.
      list = list.filter(
        (r) => isGstCustomer(r.customer) && (r.pendingGstCount || 0) > 0,
      );
    }
    // ── Sort by ────────────────────────────────────────────────────
    list.sort((a, b) => {
      switch (sortBy) {
        case "name":
          return a.customer.name.localeCompare(b.customer.name);
        case "oldest": {
          const ca = a.customer.createdAt || "";
          const cb = b.customer.createdAt || "";
          if (ca === cb) return a.customer.name.localeCompare(b.customer.name);
          return ca < cb ? -1 : 1;
        }
        case "highest":
          return Math.abs(b.net) - Math.abs(a.net);
        case "least":
          return Math.abs(a.net) - Math.abs(b.net);
        case "recent":
        default: {
          // Most Recent = latest ACTIVITY (trip/payment/invoice) first —
          // matches the "x minutes ago" line shown on every card. Falls
          // back to the customer creation date when there's no activity.
          const ca = a.lastActivity || a.customer.createdAt || "";
          const cb = b.lastActivity || b.customer.createdAt || "";
          if (ca === cb) return a.customer.name.localeCompare(b.customer.name);
          return ca < cb ? 1 : -1;
        }
      }
    });
    return list;
  }, [
    rows,
    query,
    sortBy,
    filterBalance,
    filterFollowUp,
    filterActivity,
    filterGst,
    tab,
  ]);

  const sortLabel: Record<typeof sortBy, string> = {
    recent: "Most Recent",
    highest: "Highest Amount",
    name: "By Name (A-Z)",
    oldest: "Oldest",
    least: "Least Amount",
  };

  const resetFilters = useCallback(() => {
    setFilterBalance("all");
    setFilterFollowUp("all");
    setFilterActivity("all");
    setFilterGst("all");
    setTab("all");
    setSortBy("recent");
  }, []);

  // Per-tab customer count + dues (sum of positive balances — same rule
  // as Home "To Collect", so All tab dues = Home To Collect).
  const tabStats = useMemo(() => {
    const pick = (t: "all" | "gst" | "non_gst") =>
      t === "all" ? rows : rows.filter((r) => isGstCustomer(r.customer) === (t === "gst"));
    const stat = (t: "all" | "gst" | "non_gst") => {
      const list = pick(t);
      return {
        count: list.length,
        pending: list.filter((r) => isGstCustomer(r.customer) && (r.pendingGstCount || 0) > 0).length,
        followUps: list.filter((r) => r.customer.followUp).length,
      };
    };
    return { all: stat("all"), gst: stat("gst"), non_gst: stat("non_gst") };
  }, [rows]);
  const cur = tabStats[tab];

  const pickTab = (k: "all" | "gst" | "non_gst") => {
    setTab(k);
    if (k === "non_gst") setFilterGst("all");
    // Drop the follow-up filter when the new type has none (empty list).
    if (tabStats[k].followUps === 0) setFilterFollowUp("all");
  };
  const TYPE_LABEL = { all: "All", gst: "GST", non_gst: "Non-GST" } as const;
  const BAL_LABEL = { all: "All", owes: "To Collect", advance: "Advance", settled: "Settled" } as const;
  const ACT_LABEL = { all: "All", active: "Has trips", inactive: "No trips yet" } as const;

  // Everything applied (type, sort and filters) → removable chips.
  const appliedChips = [
    tab !== "all" ? { key: "type", label: TYPE_LABEL[tab], onClear: () => setTab("all"), testID: "chip-type" } : null,
    filterBalance !== "all" ? { key: "bal", label: BAL_LABEL[filterBalance], onClear: () => setFilterBalance("all"), testID: "chip-balance" } : null,
    filterActivity !== "all" ? { key: "act", label: ACT_LABEL[filterActivity], onClear: () => setFilterActivity("all"), testID: "chip-activity" } : null,
    filterFollowUp === "flagged" ? { key: "fu", label: "Follow-up", onClear: () => setFilterFollowUp("all"), testID: "chip-followup" } : null,
    filterGst !== "all" ? { key: "gst", label: "Pending GST", onClear: () => setFilterGst("all"), testID: "chip-gst" } : null,
    sortBy !== "recent" ? { key: "sort", label: sortLabel[sortBy], onClear: () => setSortBy("recent"), testID: "customers-clear-sort" } : null,
  ].filter((c): c is NonNullable<typeof c> => !!c);
  const activeFilterCount = appliedChips.length;

  const filterGroups: FilterGroup[] = [
    {
      title: "Sort by",
      options: (["recent", "highest", "least", "name", "oldest"] as SortKey[]).map((k) => ({
        key: k, label: sortLabel[k], on: sortBy === k, onPress: () => setSortBy(k), testID: `sort-${k}`,
      })),
    },
    {
      title: "Customer type",
      options: (["all", "gst", "non_gst"] as const).map((k) => ({
        key: k,
        label: k === "all" ? "All" : `${TYPE_LABEL[k]} (${tabStats[k].count})`,
        on: tab === k,
        onPress: () => pickTab(k),
        testID: `customers-tab-${k}`,
      })),
    },
    {
      title: "Balance",
      options: (["all", "owes", "advance", "settled"] as const).map((k) => ({
        key: k, label: BAL_LABEL[k], on: filterBalance === k, onPress: () => setFilterBalance(k), testID: `filter-balance-${k}`,
      })),
    },
    {
      title: "Activity",
      options: (["all", "active", "inactive"] as const).map((k) => ({
        key: k, label: ACT_LABEL[k], on: filterActivity === k, onPress: () => setFilterActivity(k), testID: `filter-activity-${k}`,
      })),
    },
    {
      title: "Show only",
      options: [
        {
          key: "fu", label: "Follow-up flagged", on: filterFollowUp === "flagged", testID: "filter-followup-flagged",
          onPress: () => setFilterFollowUp(filterFollowUp === "flagged" ? "all" : "flagged"),
        },
        ...(tab !== "non_gst"
          ? [{
              key: "gst", label: `Pending GST${cur.pending ? ` (${cur.pending})` : ""}`, on: filterGst === "gst_pending", testID: "filter-gst-pending",
              onPress: () => setFilterGst(filterGst === "gst_pending" ? "all" : "gst_pending"),
            }]
          : []),
      ],
    },
  ];

  return (
    <View style={styles.root}>
      {/* Main page → white header + dark title; the tab bar below draws
          the divider (detail pages keep the navy header). */}
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <View style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" }}>
          <Text style={styles.title}>Parties</Text>
        </View>
      </View>
      {/* Parties: Customers (we get) | Suppliers (we pay) — primary tabs. */}
      <View style={styles.partyTabsWrap}>
        <SegmentTabs
          testIDPrefix="khata"
          value={party}
          onChange={setParty}
          tabs={[
            { key: "customers", label: "Customers", count: rows.length },
            { key: "suppliers", label: "Suppliers", count: supCount },
          ]}
        />

      </View>
      {/* Counts, search and sort/filter scroll with the list (only the
          header + bottom tabs stay fixed) — more room for customer cards. */}
      {party === "suppliers" ? <SupplierList /> : (() => { const listHeader = (
      <View style={styles.searchWrap}>
        {!isSupervisor ? (
          <PartySummaryStrip
            testID="parties-summary"
            label="You'll Get"
            amount={shortRs(rows.reduce((a, r) => a + Math.max(0, r.net), 0))}
            due={rows.filter((r) => Math.round(r.net) > 0).length}
            tone={colors.error}
            active={filterBalance === "owes"}
            onPress={() => setFilterBalance((v) => (v === "owes" ? "all" : "owes"))}
          />
        ) : null}
        <View style={styles.searchRow}>
          <SearchBar
            testID="customers-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search customers"
            // Cap system font scaling so an enlarged phone font can't
            // stretch the row past its parent (same rule as Trips).
            maxFontSizeMultiplier={1.2}
            style={{ flex: 1, minWidth: 0 }}
          />
          <FilterButton
            testID="customers-filter-btn"
            active={activeFilterCount}
            dot={tab !== "non_gst" && cur.pending > 0}
            onPress={() => setFilterOpen(true)}
          />
        </View>
        <AppliedChips onReset={resetFilters} chips={appliedChips} />
      </View>
      );
      return (
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.customer.id}
        ListHeaderComponent={listHeader}
        // Static (no moving trucks) skyline after the last card.
        ListFooterComponent={filtered.length ? <SiteSkyline animated={false} height={110} style={{ marginHorizontal: -spacing.lg, marginTop: spacing.lg }} /> : null}
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        // Footer grows to the bottom so the skyline road meets the tab bar.
        ListFooterComponentStyle={{ flexGrow: 1, justifyContent: "flex-end" }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: spacing.lg,
          // Room so the last card can scroll clear of the floating button.
          // With the skyline footer the road sits flush on the tab bar.
          paddingBottom: filtered.length ? 0 : isSupervisor ? spacing.xl : 96,
        }}
        ListEmptyComponent={
          // Skeleton until the first fetch answers — the empty copy
          // renders only once the list is confirmed empty.
          !firstLoadDone ? (
            <ListSkeleton rows={4} />
          ) : rows.length > 0 ? (
          <View style={styles.empty} testID="customers-no-match">
            <Text style={styles.emptyTitle}>No customers match</Text>
            <Text style={styles.emptyText}>
              Try another tab, search or filter.
            </Text>
            <Pressable
              testID="customers-clear-all"
              onPress={() => {
                setQuery("");
                resetFilters();
                setTab("all");
              }}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>Clear search & filters</Text>
            </Pressable>
          </View>
          ) : (
          <View style={styles.empty}>
            <Ionicons name="people-outline" size={36} color={colors.muted} style={{ marginBottom: spacing.sm }} />
            <Text style={styles.emptyTitle}>No customers yet</Text>
            {/* Single action = the "Add New Customer" button below. */}
            <Text style={[styles.emptyText, { marginBottom: 0 }]} testID="customers-empty">
              Tap Add Customer below to get started.
            </Text>
          </View>
          )
        }
        renderItem={({ item }) => (
          <CustomerCard
            testID={`customer-row-${item.customer.id}`}
            name={item.customer.name}
            photo={item.customer.photo || undefined}
            phone={item.customer.phone}
            // GST tag follows the customer type (same rule as the tabs).
            gstin={isGstCustomer(item.customer) ? item.customer.gstin || "GST" : undefined}
            // GST / Non-GST tabs already say the type — tag only on All.
            hideGstTag={tab !== "all"}
            pendingGstCount={item.pendingGstCount}
            net={item.net}
            // lastActivity falls back to createdAt when there is no trip /
            // payment yet → show "No transactions yet" in that case.
            lastSeen={item.lastActivity && item.lastActivity !== item.customer.createdAt ? item.lastActivity : undefined}
            onPress={() => router.push(`/customer/${item.customer.id}`)}
            onMore={() => setSheet({ open: true, row: item })}
            swipeActions
          />
        )}
      />
      ); })()}

      {!isSupervisor ? (
        <PrimaryFab
          testID={party === "suppliers" ? "suppliers-add-btn" : "customers-add-btn"}
          label={party === "suppliers" ? "Add Supplier" : "Add Customer"}
          collapsed={fab.collapsed}
          onTabs
          onPress={() =>
            router.push(party === "suppliers" ? "/add-customer?party=supplier" : "/add-customer")
          }
        />
      ) : null}

      <CustomerRowMenu
        row={sheet.open ? sheet.row : undefined}
        onClose={() => setSheet({ open: false })}
        onChanged={load}
        isSupervisor={isSupervisor}
      />

      <PartyFilterSheet
        testID="customers-filter-sheet"
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        groups={filterGroups}
        resultCount={filtered.length}
        onReset={resetFilters}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  partyTabsWrap: {},
  root: { flex: 1, backgroundColor: colors.surfaceHome },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: 6,
    backgroundColor: colors.surface,
  },

  title: { fontSize: 22, fontWeight: "800", color: colors.onSurface, letterSpacing: -0.3 },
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
  searchWrap: {
    // List content already has the side padding.
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  search: {
    flex: 1,
    // minWidth: 0 — lets the input shrink below its placeholder's
    // intrinsic width so the row never overflows its parent on phones
    // with enlarged system fonts (client report, Oct 2026).
    minWidth: 0,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    // Shared input typography — matches Field/SelectRow/Picker search.
    fontSize: 16,
    color: colors.onSurface,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  empty: { padding: spacing.lg, alignItems: "center" },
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
