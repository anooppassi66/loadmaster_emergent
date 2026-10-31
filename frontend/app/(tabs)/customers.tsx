import { ConfirmPopup } from "../../src/ActionPopup";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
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
import { ListSkeleton } from "../../src/ListSkeleton";
import { useToast } from "../../src/Toast";

export default function CustomersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user: me, refresh: refreshAuth } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [rows, setRows] = useState<CustomerBalance[]>([]);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; row?: CustomerBalance }>({ open: false });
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
  const [filterGst, setFilterGst] = useState<"all" | "gst" | "gst_pending">(
    "all",
  );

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
    if (filterGst === "gst") {
      list = list.filter((r) => !!(r.customer.gstin || "").trim());
    } else if (filterGst === "gst_pending") {
      // Same rule as the card's "N GST Pending" badge.
      list = list.filter(
        (r) =>
          !!(r.customer.gstin || "").trim() && (r.pendingGstCount || 0) > 0,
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

  // Compact counters shown just under the header — a quick glance at
  // the size of the customer base and how many need attention.
  //   Total     — every customer visible to the current scope
  //   Active    — customers with at least one trip (real business)
  //   Follow-up — customers explicitly flagged for a call/visit
  const counts = useMemo(() => {
    const total = rows.length;
    const active = rows.filter(
      (r) => (r.tripCount || 0) + (r.invoiceCount || 0) > 0,
    ).length;
    const followUps = rows.filter((r) => r.customer.followUp).length;
    return { total, active, followUps };
  }, [rows]);

  return (
    <View style={styles.root}>
      {/* Navy header — same brand background as the Profit & Loss page
          header (client request, Oct 2026). Title / buttons switch to
          white-on-navy so they stay clearly visible. */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>Customers</Text>
          <Text style={styles.subtitle} numberOfLines={2}>
            Manage your customers, transactions & outstanding balances.
          </Text>
        </View>
        <View style={styles.headerActions}>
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
      {/* Counts, search and sort/filter scroll with the list (only the
          header + bottom tabs stay fixed) — more room for customer cards. */}
      {(() => { const listHeader = (
      <View style={styles.searchWrap}>
        <View style={styles.countsRow}>
          <View style={[styles.countChip, styles.countChipTotal]}>
            <Text style={styles.countValue}>{counts.total}</Text>
            <Text style={styles.countLabel}>Total</Text>
          </View>
          <View style={[styles.countChip, styles.countChipActive]}>
            <Text style={[styles.countValue, styles.countValueActive]}>
              {counts.active}
            </Text>
            <Text style={[styles.countLabel, styles.countLabelActive]}>
              Active
            </Text>
          </View>
          <View style={[styles.countChip, styles.countChipFollow]}>
            <Text style={[styles.countValue, styles.countValueFollow]}>
              {counts.followUps}
            </Text>
            <Text style={[styles.countLabel, styles.countLabelFollow]}>
              Follow-up
            </Text>
          </View>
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
                label={
                  filterGst === "gst" ? "GST Customers" : "GST Pending"
                }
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
            gstin={item.customer.gstin}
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

      <ConfirmPopup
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
              toast.success("Customer deleted.");
              await load();
            },
          },
        ]}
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
          {
            key: "gst-only",
            label:
              filterGst === "gst"
                ? "GST: GST customers ✓"
                : "GST: GST customers",
            icon: "🧾",
            tone: filterGst === "gst" ? "brand" : "default",
            testID: "filter-gst-only",
            onPress: () =>
              setFilterGst(filterGst === "gst" ? "all" : "gst"),
          },
          {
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
          },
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
  // Compact chip strip showing Total / Active / Follow-up counts —
  // sits directly above the search bar so it's the first thing users
  // see when they open the tab.
  countsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: spacing.sm,
  },
  countChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  countChipTotal: {
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
  },
  countChipActive: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    // Client request (Oct 2026): smoother, rounder corners on the
    // ACTIVE card only — the other two count chips keep radius.md.
    borderRadius: radius.lg,
  },
  countChipFollow: {
    backgroundColor: "#FFF7ED",
    borderColor: "#FED7AA",
  },
  countValue: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: -0.3,
  },
  countValueActive: {
    color: "#047857",
  },
  countValueFollow: {
    color: "#B45309",
  },
  countLabel: {
    fontSize: 10.5,
    fontWeight: "800",
    color: colors.brand,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  countLabelActive: {
    color: "#047857",
  },
  countLabelFollow: {
    color: "#B45309",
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
