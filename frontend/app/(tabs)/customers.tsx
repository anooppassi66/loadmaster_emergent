import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  getAllCustomerBalances,
} from "../../src/store";
import { isGstCustomer } from "../../src/CustomerDetailsCard";
import type { CustomerBalance } from "../../src/store";
import { colors, radius, spacing } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { CustomerCard } from "../../src/CustomerCard";
import { CustomerRowMenu } from "../../src/CustomerRowMenu";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";

export default function CustomersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [rows, setRows] = useState<CustomerBalance[]>([]);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
  // Sort + Filter UI state — bottom sheets, one open at a time.
  type SortKey = "recent" | "oldest" | "name" | "highest" | "least";
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [sortOpen, setSortOpen] = useState(false);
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
  const { tab: tabParam, t: tabNonce } = useLocalSearchParams<{ tab?: string; t?: string }>();
  useEffect(() => {
    if (tabParam === "all" || tabParam === "gst" || tabParam === "non_gst") setTab(tabParam);
  }, [tabParam, tabNonce]);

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
        if (filterBalance === "owes") return r.net > 0;
        if (filterBalance === "advance") return r.net < 0;
        return r.net === 0;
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

  const activeFilterCount =
    (filterBalance !== "all" ? 1 : 0) +
    (filterFollowUp !== "all" ? 1 : 0) +
    (filterActivity !== "all" ? 1 : 0) +
    (filterGst !== "all" ? 1 : 0);

  const resetFilters = useCallback(() => {
    setFilterBalance("all");
    setFilterFollowUp("all");
    setFilterActivity("all");
    setFilterGst("all");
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
        due: list.reduce((a, r) => a + (r.net > 0 ? r.net : 0), 0),
        pending: list.filter((r) => isGstCustomer(r.customer) && (r.pendingGstCount || 0) > 0).length,
        followUps: list.filter((r) => r.customer.followUp).length,
      };
    };
    return { all: stat("all"), gst: stat("gst"), non_gst: stat("non_gst") };
  }, [rows]);
  const cur = tabStats[tab];

  return (
    <View style={styles.root}>
      {/* Navy header — same brand background as the Profit & Loss page
          header (client request, Oct 2026). Title / buttons switch to
          white-on-navy so they stay clearly visible. */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          testID="header-back-btn"
          onPress={() => router.navigate("/(tabs)")}
          style={({ pressed }) => [styles.tabBack, pressed && { opacity: 0.7 }]}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>Customers</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Manage your customers
          </Text>
        </View>

      </View>
      {/* Counts, search and sort/filter scroll with the list (only the
          header + bottom tabs stay fixed) — more room for customer cards. */}
      {(() => { const listHeader = (
      <View style={styles.searchWrap}>
        <View style={styles.tabsRow} accessibilityRole="tablist">
          {([
            ["all", "All"],
            ["gst", "GST"],
            ["non_gst", "Non-GST"],
          ] as const).map(([k, label]) => {
            const on = tab === k;
            return (
              <Pressable
                key={k}
                testID={`customers-tab-${k}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setTab(k);
                  if (k === "non_gst") setFilterGst("all");
                  // Drop the follow-up filter when the new tab has none
                  // (its chip would be hidden, leaving an empty list).
                  if (tabStats[k].followUps === 0) setFilterFollowUp("all");
                }}
                style={[styles.tabBtn, on && styles.tabBtnOn]}
              >
                <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>
                  {label} ({tabStats[k].count})
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.tabSummary}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.tabSummaryLbl}>
              {tab === "all" ? "Total dues" : tab === "gst" ? "GST customer dues" : "Non-GST customer dues"}
            </Text>
            <Text style={styles.tabSummaryAmt} numberOfLines={1} testID="customers-tab-due">
              {formatCurrency(cur.due)}
            </Text>
          </View>
          {tab !== "non_gst" && cur.pending > 0 ? (
            <Pressable
              testID="customers-gst-pending-chip"
              hitSlop={6}
              onPress={() => setFilterGst(filterGst === "gst_pending" ? "all" : "gst_pending")}
              style={[styles.miniChip, styles.miniChipAmber, filterGst === "gst_pending" && styles.miniChipAmberOn]}
            >
              <Text style={styles.miniChipAmberText}>{cur.pending} GST Pending</Text>
            </Pressable>
          ) : null}
          {cur.followUps > 0 ? (
            <Pressable
              testID="customers-followup-chip"
              hitSlop={6}
              onPress={() => setFilterFollowUp(filterFollowUp === "flagged" ? "all" : "flagged")}
              style={[styles.miniChip, filterFollowUp === "flagged" && styles.miniChipOn]}
            >
              <Text style={styles.miniChipText}>{cur.followUps} Follow-up</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.searchRow}>
          <TextInput
            testID="customers-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search customers"
            placeholderTextColor={colors.muted}
            // Cap system font scaling so an enlarged phone font can't
            // stretch the row past its parent (same rule as Trips).
            maxFontSizeMultiplier={1.2}
            style={styles.search}
          />
          <Pressable
            testID="customers-sort-btn"
            onPress={() => setSortOpen(true)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              sortBy !== "recent" && styles.iconBtnActive,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons
              name="swap-vertical"
              size={18}
              color={
                sortBy !== "recent"
                  ? colors.brandPrimary
                  : colors.onSurfaceSecondary
              }
            />
          </Pressable>
          <Pressable
            testID="customers-filter-btn"
            onPress={() => setFilterOpen(true)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.iconBtn,
              activeFilterCount > 0 && styles.iconBtnActive,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={
                activeFilterCount > 0
                  ? colors.brandPrimary
                  : colors.onSurfaceSecondary
              }
            />
            {activeFilterCount > 0 ? (
              <View style={styles.iconBtnBadge}>
                <Text style={styles.iconBtnBadgeText}>
                  {activeFilterCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
        {sortBy !== "recent" || activeFilterCount > 0 ? (
          <View style={styles.appliedRow}>
            {sortBy !== "recent" ? (
              <View style={styles.appliedChip}>
                <Ionicons
                  name="swap-vertical"
                  size={11}
                  color={colors.brandPrimary}
                />
                <Text style={styles.appliedChipText}>
                  Sort: {sortLabel[sortBy]}
                </Text>
                <Pressable
                  testID="customers-clear-sort"
                  onPress={() => setSortBy("recent")}
                  hitSlop={8}
                >
                  <Ionicons
                    name="close"
                    size={11}
                    color={colors.brandPrimary}
                  />
                </Pressable>
              </View>
            ) : null}
            {filterBalance !== "all" ? (
              <AppliedChip
                label={`Balance: ${
                  filterBalance === "owes"
                    ? "Owes me"
                    : filterBalance === "advance"
                      ? "In advance"
                      : "Settled"
                }`}
                onClear={() => setFilterBalance("all")}
                testID="chip-balance"
              />
            ) : null}
            {filterFollowUp === "flagged" ? (
              <AppliedChip
                label="Follow-up: Flagged"
                onClear={() => setFilterFollowUp("all")}
                testID="chip-followup"
              />
            ) : null}
            {filterActivity !== "all" ? (
              <AppliedChip
                label={`Activity: ${filterActivity === "active" ? "Active" : "No trips"}`}
                onClear={() => setFilterActivity("all")}
                testID="chip-activity"
              />
            ) : null}
            {filterGst !== "all" ? (
              <AppliedChip
                label="GST Pending"
                onClear={() => setFilterGst("all")}
                testID="chip-gst"
              />
            ) : null}
            {activeFilterCount > 0 ? (
              <Pressable
                testID="customers-reset-all"
                onPress={resetFilters}
                style={({ pressed }) => [
                  styles.resetAllBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.resetAllText}>Reset filters</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      );
      return (
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.customer.id}
        ListHeaderComponent={listHeader}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          // Room so the last card can scroll clear of the floating button.
          paddingBottom: isSupervisor ? spacing.xl : 96,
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
          )
        }
        renderItem={({ item }) => (
          <CustomerCard
            testID={`customer-row-${item.customer.id}`}
            name={item.customer.name}
            phone={item.customer.phone}
            // GST tag follows the customer type (same rule as the tabs).
            gstin={isGstCustomer(item.customer) ? item.customer.gstin || "GST" : undefined}
            // GST / Non-GST tabs already say the type — tag only on All.
            hideGstTag={tab !== "all"}
            tripCount={item.tripCount}
            invoiceCount={item.invoiceCount}
            pendingGstCount={item.pendingGstCount}
            net={item.net}
            lastActivity={item.lastActivity}
            onPress={() => router.push(`/customer/${item.customer.id}`)}
            onMore={() => setSheet({ open: true, row: item })}
          />
        )}
      />
      ); })()}

      {!isSupervisor ? (
        <Pressable
          testID="customers-add-btn"
          onPress={() => router.push("/add-customer")}
          style={({ pressed }) => [styles.fab, pressed && { opacity: 0.9, transform: [{ scale: 0.97 }] }]}
          accessibilityRole="button"
          accessibilityLabel="Add New Customer"
        >
          <Ionicons name="person-add" size={15} color="#FFFFFF" />
          <Text style={styles.fabText}>Add New Customer</Text>
        </Pressable>
      ) : null}

      <CustomerRowMenu
        row={sheet.open ? sheet.row : undefined}
        onClose={() => setSheet({ open: false })}
        onChanged={load}
        isSupervisor={isSupervisor}
      />

      {/* Sort By — single-select radio-style sheet */}
      <ActionSheet
        testID="customers-sort-sheet"
        visible={sortOpen}
        onClose={() => setSortOpen(false)}
        title="Sort by"
        subtitle={`Current: ${sortLabel[sortBy]}`}
        actions={(
          [
            ["recent", "Most Recent", "🕒"],
            ["highest", "Highest Amount", "💰"],
            ["name", "By Name (A-Z)", "🔤"],
            ["oldest", "Oldest", "📜"],
            ["least", "Least Amount", "🪙"],
          ] as [SortKey, string, string][]
        ).map(([key, label, icon]) => ({
          key,
          label: sortBy === key ? `${label} ✓` : label,
          icon,
          tone: (sortBy === key ? "brand" : "default") as
            | "brand"
            | "default",
          testID: `sort-${key}`,
          onPress: () => setSortBy(key),
        }))}
      />

      {/* Filter By — 4 dimensions, each independent. */}
      <ActionSheet
        testID="customers-filter-sheet"
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filter by"
        subtitle={
          activeFilterCount > 0
            ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} applied`
            : "Narrow the list by category"
        }
        actions={[
          {
            key: "bal-all",
            label:
              filterBalance === "all"
                ? "Balance: All ✓"
                : "Balance: All",
            icon: "⚖️",
            tone: filterBalance === "all" ? "brand" : "default",
            testID: "filter-balance-all",
            onPress: () => setFilterBalance("all"),
          },
          {
            key: "bal-owes",
            label:
              filterBalance === "owes"
                ? "Balance: Owes me ✓"
                : "Balance: Owes me",
            icon: "🟥",
            tone: filterBalance === "owes" ? "brand" : "default",
            testID: "filter-balance-owes",
            onPress: () => setFilterBalance("owes"),
          },
          {
            key: "bal-adv",
            label:
              filterBalance === "advance"
                ? "Balance: In advance ✓"
                : "Balance: In advance",
            icon: "🟩",
            tone: filterBalance === "advance" ? "brand" : "default",
            testID: "filter-balance-advance",
            onPress: () => setFilterBalance("advance"),
          },
          {
            key: "bal-settled",
            label:
              filterBalance === "settled"
                ? "Balance: Settled ✓"
                : "Balance: Settled",
            icon: "⚪️",
            tone: filterBalance === "settled" ? "brand" : "default",
            testID: "filter-balance-settled",
            onPress: () => setFilterBalance("settled"),
          },
          {
            key: "fu-flag",
            label:
              filterFollowUp === "flagged"
                ? "Follow-up: Flagged ✓"
                : "Follow-up: Flagged only",
            icon: "⭐",
            tone: filterFollowUp === "flagged" ? "brand" : "default",
            testID: "filter-followup-flagged",
            onPress: () =>
              setFilterFollowUp(
                filterFollowUp === "flagged" ? "all" : "flagged",
              ),
          },
          {
            key: "act-active",
            label:
              filterActivity === "active"
                ? "Activity: Active (has trips) ✓"
                : "Activity: Active (has trips)",
            icon: "🚚",
            tone: filterActivity === "active" ? "brand" : "default",
            testID: "filter-activity-active",
            onPress: () =>
              setFilterActivity(
                filterActivity === "active" ? "all" : "active",
              ),
          },
          {
            key: "act-inactive",
            label:
              filterActivity === "inactive"
                ? "Activity: No trips yet ✓"
                : "Activity: No trips yet",
            icon: "🆕",
            tone: filterActivity === "inactive" ? "brand" : "default",
            testID: "filter-activity-inactive",
            onPress: () =>
              setFilterActivity(
                filterActivity === "inactive" ? "all" : "inactive",
              ),
          },
          ...(tab !== "non_gst" ? [{
            key: "gst-pending",
            label:
              filterGst === "gst_pending"
                ? "GST: Pending GST ✓"
                : "GST: Pending GST",
            icon: "⚠️",
            tone: filterGst === "gst_pending" ? "brand" : "default",
            testID: "filter-gst-pending",
            onPress: () =>
              setFilterGst(filterGst === "gst_pending" ? "all" : "gst_pending"),
          }] : []),
          ...(activeFilterCount > 0
            ? [
                {
                  key: "reset",
                  label: "Reset all filters",
                  icon: "♻️",
                  tone: "danger" as const,
                  testID: "filter-reset-all",
                  onPress: resetFilters,
                },
              ]
            : []),
        ]}
      />
    </View>
  );
}

/** Removable chip used in the applied-filter row above the list. */
function AppliedChip({
  label,
  onClear,
  testID,
}: {
  label: string;
  onClear: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.appliedChip}>
      <Text style={styles.appliedChipText} numberOfLines={1}>
        {label}
      </Text>
      <Pressable testID={testID} onPress={onClear} hitSlop={8}>
        <Ionicons name="close" size={11} color={colors.brandPrimary} />
      </Pressable>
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
    paddingBottom: spacing.md,
    backgroundColor: colors.brand,
  },
  tabBack: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    marginRight: spacing.sm,
  },
  title: { fontSize: 20, fontWeight: "900", color: "#fff", letterSpacing: -0.3 },
  subtitle: { fontSize: 11.5, fontWeight: "500", color: "#CBD5E1", marginTop: 1 },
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
  fab: {
    position: "absolute",
    right: spacing.lg,
    bottom: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.brand,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  fabText: { color: "#fff", fontWeight: "800", fontSize: 12.5 },
  searchWrap: {
    // List content already has the side padding.
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  // All / GST / Non-GST segmented tabs above the search bar.
  tabsRow: {
    flexDirection: "row",
    padding: 4,
    gap: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
    marginBottom: spacing.sm,
  },
  tabBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  tabBtnOn: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  tabText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  tabTextOn: { color: colors.brand, fontWeight: "700" },
  tabSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
  },
  tabSummaryLbl: { fontSize: 12, color: colors.onSurfaceSecondary, fontWeight: "500" },
  tabSummaryAmt: { fontSize: 17, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  miniChip: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  miniChipOn: { borderColor: colors.brand, backgroundColor: colors.brandTertiary },
  miniChipText: { fontSize: 12, fontWeight: "600", color: colors.onSurface },
  miniChipAmber: { borderColor: "#FCD34D", backgroundColor: "#FFFBEB" },
  miniChipAmberOn: { borderColor: "#D97706", backgroundColor: "#FEF3C7" },
  miniChipAmberText: { fontSize: 12, fontWeight: "700", color: "#B45309" },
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
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  iconBtnBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  appliedRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
  },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandPrimary,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 260,
  },
  appliedChipText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  resetAllBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  resetAllText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#DC2626",
    textDecorationLine: "underline",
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
