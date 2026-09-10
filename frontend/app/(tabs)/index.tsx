import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  formatDate,
  getActiveTenantId,
  getAllCustomerBalances,
  getDashboardTotals,
  getMyAdminScope,
  listAdmins,
  listMaterials,
  listPayments,
  listPublishedTrips,
  listPendingPurchaseBills,
  listSupervisorBalanceCards,
  listTripsMissingBillPhoto,
  listVehicles,
  setActiveTenantId,
} from "../../src/store";
import type { CustomerBalance } from "../../src/store";
import type { Material, Payment, Trip, User, Vehicle } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { Card } from "../../src/ui";
import { apiGetBusinessSettings } from "../../src/api";
import { CustomerCard } from "../../src/CustomerCard";
import { PickerModal } from "../../src/Picker";
import { useAuth, hasAccess } from "../../src/auth";
import { shouldShowGstReminder } from "../../src/gstReminder";
export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [totals, setTotals] = useState({
    totalDebit: 0,
    totalCredit: 0,
    net: 0,
    tripCount: 0,
    customerCount: 0,
  });
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  const [allCustomers, setAllCustomers] = useState<CustomerBalance[]>([]);
  const [allTrips, setAllTrips] = useState<Trip[]>([]);
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [businessName, setBusinessName] = useState("GSM Suppliers");
  const [logo, setLogo] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const { user: me } = useAuth();
  const isSuperAdmin = me?.role === "super_admin";
  const [admins, setAdmins] = useState<User[]>([]);
  const [activeTenant, setActiveTenantState] = useState<string | null>(null);
  const [showTenantPicker, setShowTenantPicker] = useState(false);
  const [gstReminderActive, setGstReminderActive] = useState(false);
  const [missingBillCount, setMissingBillCount] = useState(0);
  const [pendingPurchaseCount, setPendingPurchaseCount] = useState(0);
  const [supervisorBalances, setSupervisorBalances] = useState<
    Awaited<ReturnType<typeof listSupervisorBalanceCards>>
  >([]);

  const load = useCallback(async () => {
    const [t, c, trips, pays, mats, vehs, ads, active] = await Promise.all([
      getDashboardTotals(),
      getAllCustomerBalances(),
      listPublishedTrips(),
      listPayments(),
      listMaterials(),
      listVehicles(),
      listAdmins(),
      getActiveTenantId(),
    ]);
    setTotals(t);
    setAllCustomers(c);
    setAllTrips(trips);
    setAllPayments(pays);
    setMaterials(mats);
    setVehicles(vehs);
    setAdmins(ads);
    setActiveTenantState(active);
    // Admin / Super Admin see the GST monthly reminder from the 14th onward
    if (me?.role !== "supervisor") {
      setGstReminderActive(await shouldShowGstReminder(active));
    } else {
      setGstReminderActive(false);
    }
    setMissingBillCount((await listTripsMissingBillPhoto()).length);
    if (me?.role !== "supervisor") {
      const pend = await listPendingPurchaseBills();
      const today = new Date().getDate();
      setPendingPurchaseCount(today >= 14 ? pend.length : 0);
      // Supervisor balance cards — only admins & super admins see them.
      setSupervisorBalances(await listSupervisorBalanceCards());
    } else {
      setPendingPurchaseCount(0);
      setSupervisorBalances([]);
    }
    setCustomers(
      c.sort((a, b) => Math.abs(b.net) - Math.abs(a.net)).slice(0, 6),
    );
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      // Empty for fresh admin tenants — Home renders a "Your Business Name"
      // placeholder + upload-logo affordance until they set their branding.
      setBusinessName((s.businessName || "").trim());
      setLogo(s.logo || undefined);
    } catch {
      // ignore — keep defaults
    }
  }, [me?.role]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const q = query.trim().toLowerCase();
  const isSearching = q.length > 0;

  const custName = useCallback(
    (cid: string) =>
      allCustomers.find((cb) => cb.customer.id === cid)?.customer.name || "—",
    [allCustomers],
  );
  const matName = useCallback(
    (mid: string) => materials.find((m) => m.id === mid)?.name || "—",
    [materials],
  );
  const vehNum = useCallback(
    (vid?: string | null) =>
      vid ? vehicles.find((v) => v.id === vid)?.number || "" : "",
    [vehicles],
  );

  const matchedCustomers = useMemo(() => {
    if (!isSearching) return [];
    return allCustomers
      .filter((cb) => {
        const c = cb.customer;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || "").toLowerCase().includes(q) ||
          (c.address || "").toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [isSearching, allCustomers, q]);

  const matchedTrips = useMemo(() => {
    if (!isSearching) return [];
    return allTrips
      .filter((t) => {
        const cn = (t.customerName || custName(t.customerId)).toLowerCase();
        const mn = (t.materialName || matName(t.materialId)).toLowerCase();
        const vn = (t.vehicleNumber || vehNum(t.vehicleId)).toLowerCase();
        const dc = (t.dcNo || "").toLowerCase();
        const site = (t.siteLandmark || "").toLowerCase();
        return (
          cn.includes(q) ||
          mn.includes(q) ||
          vn.includes(q) ||
          dc.includes(q) ||
          site.includes(q)
        );
      })
      .sort((a, b) => {
        const ca = a.createdAt || a.date || "";
        const cb = b.createdAt || b.date || "";
        return ca < cb ? 1 : -1;
      })
      .slice(0, 30);
  }, [isSearching, allTrips, q, custName, matName, vehNum]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: spacing.xl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#fff" />}
      >
        {/* Hero */}
        <LinearGradient
          colors={[colors.brand, colors.surfaceInverse]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.heroBrandRow}>
            <Pressable
              testID="home-logo-edit"
              onPress={() =>
                hasAccess(me, "canEditBranding")
                  ? router.push("/business-settings")
                  : undefined
              }
              hitSlop={6}
              style={styles.logoWrap}
              disabled={!hasAccess(me, "canEditBranding")}
            >
              {logo ? (
                <Image
                  source={{ uri: logo }}
                  style={styles.heroLogo}
                  resizeMode="contain"
                />
              ) : (
                <View style={[styles.heroLogo, styles.logoPlaceholder]}>
                  <Ionicons
                    name="image-outline"
                    size={22}
                    color="rgba(255,255,255,0.9)"
                  />
                </View>
              )}
              {hasAccess(me, "canEditBranding") ? (
                <View style={styles.logoEditBadge}>
                  <Ionicons name="pencil" size={10} color="#FFFFFF" />
                </View>
              ) : null}
            </Pressable>
            <View style={{ flex: 1 }}>
              {businessName ? (
                <Text style={styles.heroBrand} numberOfLines={1}>
                  {businessName}
                </Text>
              ) : (
                <Pressable
                  testID="home-name-edit"
                  onPress={() =>
                    hasAccess(me, "canEditBranding")
                      ? router.push("/business-settings")
                      : undefined
                  }
                  disabled={!hasAccess(me, "canEditBranding")}
                >
                  <Text
                    style={[styles.heroBrand, styles.heroBrandPlaceholder]}
                    numberOfLines={1}
                  >
                    Your Business Name
                  </Text>
                </Pressable>
              )}
              <Text style={styles.heroSub}>Business Ledger</Text>
            </View>
            <Pressable
              testID="home-followups-bell"
              onPress={() => router.push("/notifications")}
              hitSlop={8}
              style={styles.bellBtn}
            >
              <Ionicons name="notifications" size={20} color="#FFFFFF" />
              {(() => {
                const followUps = allCustomers.filter(
                  (cb) => cb.customer.followUp,
                ).length;
                const total =
                  followUps +
                  (gstReminderActive ? 1 : 0) +
                  (missingBillCount > 0 ? 1 : 0) +
                  (pendingPurchaseCount > 0 ? 1 : 0);
                return total > 0 ? (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>{total}</Text>
                  </View>
                ) : null;
              })()}
            </Pressable>
          </View>

          {isSuperAdmin ? (
            <Pressable
              testID="home-tenant-switcher"
              onPress={() => setShowTenantPicker(true)}
              style={styles.tenantPill}
            >
              <Ionicons name="swap-horizontal" size={14} color="#FFFFFF" />
              <Text style={styles.tenantPillLabel}>Managing:</Text>
              <Text style={styles.tenantPillValue} numberOfLines={1}>
                {activeTenant
                  ? admins.find((a) => a.id === activeTenant)?.name ||
                    "Unknown admin"
                  : "All Tenants"}
              </Text>
              <Ionicons name="chevron-down" size={14} color="#FFFFFF" />
            </Pressable>
          ) : null}

          <View style={styles.netCard}>
            <Text style={styles.netLabel}>Net Balance</Text>
            <Text
              style={[
                styles.netAmount,
                { color: totals.net >= 0 ? colors.error : colors.success },
              ]}
              testID="home-net-balance"
            >
              {formatCurrency(totals.net)}
            </Text>
            <Text style={styles.netHint}>
              {totals.net >= 0 ? "Customers will pay you" : "You will pay customers"}
            </Text>
          </View>

          <View style={styles.heroRow}>
            <MetricCell
              icon="arrow-down-circle"
              label="Total Debit"
              suffix="(-)"
              value={formatCurrency(totals.totalDebit)}
              tone="danger"
              testID="home-total-debit"
            />
            <MetricCell
              icon="arrow-up-circle"
              label="Total Credit"
              suffix="(+)"
              value={formatCurrency(totals.totalCredit)}
              tone="success"
              testID="home-total-credit"
            />
            <MetricCell
              icon="cube"
              label="Total Trips"
              value={String(totals.tripCount)}
              tone="light"
              testID="home-trip-count"
            />
          </View>
        </LinearGradient>

        {/* Search bar */}
        <View style={styles.searchWrap}>
          <View style={styles.searchRow}>
            <Ionicons
              name="search"
              size={18}
              color={colors.muted}
              style={{ marginRight: 8 }}
            />
            <TextInput
              testID="home-search-input"
              value={query}
              onChangeText={setQuery}
              placeholder="Search customer, phone, DC no, material…"
              placeholderTextColor={colors.muted}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {isSearching ? (
              <Pressable
                testID="home-search-clear"
                onPress={() => setQuery("")}
                hitSlop={10}
                style={styles.searchClear}
              >
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={colors.muted}
                />
              </Pressable>
            ) : null}
          </View>
        </View>

        {isSearching ? (
          <View style={styles.section}>
            {matchedCustomers.length === 0 && matchedTrips.length === 0 ? (
              <Card>
                <Text style={styles.emptyTitle}>No results for “{query}”</Text>
                <Text style={styles.emptyText}>
                  Try a customer name, phone, DC number, or material.
                </Text>
              </Card>
            ) : null}

            {matchedCustomers.length > 0 ? (
              <>
                <Text style={styles.searchGroup}>
                  CUSTOMERS ({matchedCustomers.length})
                </Text>
                {matchedCustomers.map((c) => (
                  <CustomerCard
                    key={c.customer.id}
                    testID={`home-search-cust-${c.customer.id}`}
                    name={c.customer.name}
                    phone={c.customer.phone}
                    tripCount={c.tripCount}
                    net={c.net}
                    lastActivity={c.lastActivity}
                    onPress={() => router.push(`/customer/${c.customer.id}`)}
                  />
                ))}
              </>
            ) : null}

            {matchedTrips.length > 0 ? (
              <>
                <Text style={styles.searchGroup}>
                  TRIPS ({matchedTrips.length})
                </Text>
                {matchedTrips.map((t) => (
                  <Pressable
                    key={t.id}
                    testID={`home-search-trip-${t.id}`}
                    onPress={() => router.push(`/customer/${t.customerId}`)}
                    style={({ pressed }) => [
                      styles.tripRow,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={styles.tripTopRow}>
                        <Text style={styles.tripCust} numberOfLines={1}>
                          {t.customerName || custName(t.customerId)}
                        </Text>
                        <Text style={styles.tripAmt}>
                          {formatCurrency(t.amount)}
                        </Text>
                      </View>
                      <Text style={styles.tripMeta} numberOfLines={1}>
                        {formatDate(t.date)}
                        {t.dcNo ? ` · DC ${t.dcNo}` : ""}
                        {" · "}
                        {t.materialName || matName(t.materialId)}
                        {t.vehicleNumber || vehNum(t.vehicleId)
                          ? ` · ${t.vehicleNumber || vehNum(t.vehicleId)}`
                          : ""}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>
                ))}
              </>
            ) : null}
          </View>
        ) : null}

        {isSearching ? null : (
          <>
        {me?.role !== "supervisor" && supervisorBalances.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Supervisor Balances</Text>
              <Text style={styles.sectionSubtle}>
                {supervisorBalances.length}{" "}
                {supervisorBalances.length === 1 ? "person" : "people"}
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.supBalRow}
            >
              {supervisorBalances.map((b) => (
                <Pressable
                  key={b.supervisorId}
                  testID={`sup-balance-${b.supervisorId}`}
                  onPress={() =>
                    router.push(`/supervisor-balance/${b.supervisorId}`)
                  }
                  style={({ pressed }) => [
                    styles.supBalCard,
                    b.remaining < 0
                      ? styles.supBalCardDanger
                      : b.remaining === 0
                        ? styles.supBalCardMuted
                        : styles.supBalCardHealthy,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={styles.supBalHeader}>
                    <View style={styles.supBalAvatar}>
                      <Text style={styles.supBalAvatarText}>
                        {(b.supervisor.name || "?").slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.supBalName} numberOfLines={1}>
                        {b.supervisor.name}
                      </Text>
                      <Text style={styles.supBalRole}>Supervisor</Text>
                    </View>
                  </View>
                  <Text style={styles.supBalBigLabel}>Remaining balance</Text>
                  <Text
                    style={[
                      styles.supBalBigAmt,
                      b.remaining < 0 && { color: colors.danger },
                    ]}
                  >
                    {formatCurrency(b.remaining)}
                  </Text>
                  <View style={styles.supBalGrid}>
                    <View style={styles.supBalCell}>
                      <Text style={styles.supBalCellLbl}>Total Advance</Text>
                      <Text style={styles.supBalCellVal}>
                        {formatCurrency(b.totalAdvance)}
                      </Text>
                    </View>
                    <View style={styles.supBalCell}>
                      <Text style={styles.supBalCellLbl}>Today</Text>
                      <Text style={styles.supBalCellVal}>
                        {formatCurrency(b.todayExpenses)}
                      </Text>
                    </View>
                    <View style={styles.supBalCell}>
                      <Text style={styles.supBalCellLbl}>Total Expenses</Text>
                      <Text style={styles.supBalCellVal}>
                        {formatCurrency(b.totalExpenses)}
                      </Text>
                    </View>
                    <View style={styles.supBalCell}>
                      <Text style={styles.supBalCellLbl}>Settled</Text>
                      <Text style={styles.supBalCellVal}>
                        {formatCurrency(b.totalSettled)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.supBalCta}>Tap for details ›</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {/* Quick actions */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            {hasAccess(me, "canAccessTrips") ? (
              <ActionTile
                testID="home-action-add-trip"
                icon="＋"
                label="Add Trip"
                onPress={() => router.push("/add-trip")}
                tone={colors.error}
              />
            ) : null}
            {hasAccess(me, "canAccessPayments") ? (
              <ActionTile
                testID="home-action-add-payment"
                icon="₹"
                label="Add Payment"
                onPress={() => router.push("/add-payment")}
                tone={colors.success}
              />
            ) : null}
            {hasAccess(me, "canAccessCustomers") ? (
              <ActionTile
                testID="home-action-add-customer"
                icon="♟"
                label="New Customer"
                onPress={() => router.push("/add-customer")}
                tone={colors.brandPrimary}
              />
            ) : null}
            <ActionTile
              testID="home-action-manage"
              icon="☰"
              label="Manage"
              onPress={() => router.push("/manage")}
              tone={colors.info}
            />
          </View>
        </View>

        {/* Follow-ups moved to dedicated /notifications screen */}

        {/* Recent trips (last 3) */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Recent Trips</Text>
            <Pressable
              testID="home-view-all-trips"
              onPress={() => router.push("/(tabs)/trips")}
            >
              <Text style={styles.link}>View all →</Text>
            </Pressable>
          </View>
          {allTrips.length === 0 ? (
            <Card>
              <Text style={styles.emptyTitle}>No trips yet</Text>
              <Text style={styles.emptyText}>
                Log your first trip to see it here at a glance.
              </Text>
              <Pressable
                testID="home-empty-add-trip"
                onPress={() => router.push("/add-trip")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>+ Add Trip</Text>
              </Pressable>
            </Card>
          ) : (
            [...allTrips]
              .sort((a, b) => {
                // Newest recorded first — use createdAt (record time),
                // fall back to business date for legacy rows.
                const at = a.createdAt || a.date || "";
                const bt = b.createdAt || b.date || "";
                return at < bt ? 1 : -1;
              })
              .slice(0, 3)
              .map((t) => (
                <Pressable
                  key={t.id}
                  testID={`home-recent-trip-${t.id}`}
                  onPress={() => router.push(`/customer/${t.customerId}`)}
                  style={({ pressed }) => [
                    styles.tripRow,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <View style={styles.tripTopRow}>
                      <Text style={styles.tripCust} numberOfLines={1}>
                        {t.customerName || custName(t.customerId)}
                      </Text>
                      <Text style={styles.tripAmt}>
                        {formatCurrency(t.amount)}
                      </Text>
                    </View>
                    <Text style={styles.tripMeta} numberOfLines={1}>
                      {formatDate(t.date)}
                      {t.dcNo ? ` · DC ${t.dcNo}` : ""}
                      {" · "}
                      {t.materialName || matName(t.materialId)}
                      {t.siteLandmark ? ` · ${t.siteLandmark}` : ""}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.muted}
                  />
                </Pressable>
              ))
          )}
        </View>

        {/* Recent payments (last 3) */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Recent Payments</Text>
            <Pressable
              testID="home-view-all-payments"
              onPress={() => router.push("/add-payment")}
            >
              <Text style={styles.link}>+ Add →</Text>
            </Pressable>
          </View>
          {allPayments.length === 0 ? (
            <Card>
              <Text style={styles.emptyTitle}>No payments yet</Text>
              <Text style={styles.emptyText}>
                Record your first payment to see cash-in at a glance.
              </Text>
              <Pressable
                testID="home-empty-add-payment"
                onPress={() => router.push("/add-payment")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>+ Add Payment</Text>
              </Pressable>
            </Card>
          ) : (
            [...allPayments]
              .sort((a, b) => {
                // Freshly recorded payment shows first, tie-break on date.
                const ca = a.createdAt || "";
                const cb = b.createdAt || "";
                if (ca !== cb) return ca < cb ? 1 : -1;
                return a.date < b.date ? 1 : -1;
              })
              .slice(0, 3)
              .map((p) => (
                <Pressable
                  key={p.id}
                  testID={`home-recent-payment-${p.id}`}
                  onPress={() => router.push(`/customer/${p.customerId}`)}
                  style={({ pressed }) => [
                    styles.tripRow,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={styles.payIcon}>
                    <Ionicons name="cash" size={16} color={colors.success} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.tripTopRow}>
                      <Text style={styles.tripCust} numberOfLines={1}>
                        {custName(p.customerId)}
                      </Text>
                      <Text style={[styles.tripAmt, { color: colors.success }]}>
                        +{formatCurrency(p.amount)}
                      </Text>
                    </View>
                    <Text style={styles.tripMeta} numberOfLines={1}>
                      {formatDate(p.date)}
                      {p.method ? ` · ${p.method}` : ""}
                      {p.note ? ` · ${p.note}` : ""}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.muted}
                  />
                </Pressable>
              ))
          )}
        </View>

        {/* Recent customers */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Customers</Text>
            <Pressable
              testID="home-view-all-customers"
              onPress={() => router.push("/(tabs)/customers")}
            >
              <Text style={styles.link}>View all →</Text>
            </Pressable>
          </View>
          {customers.length === 0 ? (
            <Card>
              <Text style={styles.emptyTitle}>No customers yet</Text>
              <Text style={styles.emptyText}>
                Add your first customer to start tracking trips and payments.
              </Text>
              <Pressable
                testID="home-empty-add-customer"
                onPress={() => router.push("/add-customer")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>+ New Customer</Text>
              </Pressable>
            </Card>
          ) : (
            customers.map((c) => (
              <CustomerCard
                key={c.customer.id}
                testID={`home-customer-row-${c.customer.id}`}
                name={c.customer.name}
                phone={c.customer.phone}
                tripCount={c.tripCount}
                net={c.net}
                lastActivity={c.lastActivity}
                onPress={() => router.push(`/customer/${c.customer.id}`)}
              />
            ))
          )}
        </View>

        {/* Manage rows moved to /manage screen (Quick Actions → Manage) */}
          </>
        )}
      </ScrollView>
      {isSuperAdmin ? (
        <PickerModal
          visible={showTenantPicker}
          onClose={() => setShowTenantPicker(false)}
          title="Switch Tenant"
          emptyText="No Admin users yet. Create one from Manage → Users."
          options={[
            { id: "__all__", label: "All Tenants (Super Admin view)" },
            ...admins.map((a) => ({ id: a.id, label: a.name, hint: a.phone })),
          ]}
          onSelect={async (id) => {
            const next = id === "__all__" ? null : id;
            await setActiveTenantId(next);
            setActiveTenantState(next);
            await load();
          }}
        />
      ) : null}
    </View>
  );
}

function ManageRow({
  icon,
  label,
  hint,
  onPress,
  testID,
}: {
  icon: string;
  label: string;
  hint: string;
  onPress: () => void;
  testID?: string;
}) {
  // Kept for future use; Manage rows now live in /manage
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.manageRow, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.manageIcon}>
        <Text style={styles.manageIconText}>{icon}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.manageLabel}>{label}</Text>
        <Text style={styles.manageHint}>{hint}</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>
    </Pressable>
  );
}
// Suppress unused-var warning while keeping the helper for future reuse
void ManageRow;

function MetricCell({
  icon,
  label,
  suffix,
  value,
  tone,
  testID,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  suffix?: string;
  value: string;
  tone: "danger" | "success" | "light";
  testID?: string;
}) {
  const valueColor =
    tone === "danger" ? "#FCA5A5" : tone === "success" ? "#86EFAC" : "#FFFFFF";
  const iconBg =
    tone === "danger"
      ? "rgba(252,165,165,0.18)"
      : tone === "success"
        ? "rgba(134,239,172,0.18)"
        : "rgba(255,255,255,0.18)";
  const iconColor =
    tone === "danger" ? "#FCA5A5" : tone === "success" ? "#86EFAC" : "#FFFFFF";
  return (
    <View style={styles.metricCard}>
      <View style={[styles.metricIconWrap, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={16} color={iconColor} />
      </View>
      <Text style={styles.metricLabel} numberOfLines={2}>
        {label}
        {suffix ? (
          <Text style={[styles.metricLabel, { color: valueColor }]}>
            {" "}{suffix}
          </Text>
        ) : null}
      </Text>
      <Text
        testID={testID}
        style={[styles.metricValue, { color: valueColor }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

function ActionTile({
  icon,
  label,
  onPress,
  tone,
  testID,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  tone: string;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.actionTile, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.actionIcon, { backgroundColor: tone }]}>
        <Text style={styles.actionIconText}>{icon}</Text>
      </View>
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  hero: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  heroBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  heroLogo: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  logoWrap: {
    position: "relative",
  },
  logoPlaceholder: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  logoEditBadge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.brand,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  heroBrand: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  heroBrandPlaceholder: {
    color: "rgba(255,255,255,0.55)",
    fontStyle: "italic",
    fontWeight: "600",
  },
  heroSub: {
    color: "#CBD5E1",
    fontSize: 13,
    marginTop: 2,
  },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
    position: "relative",
  },
  tenantPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderRadius: 999,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    maxWidth: "100%",
  },
  tenantPillLabel: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  tenantPillValue: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },
  bellBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.brand,
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
    lineHeight: 12,
  },
  netCard: {
    marginTop: spacing.lg,
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  netLabel: {
    color: "#CBD5E1",
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    fontWeight: "700",
  },
  netAmount: {
    fontFamily: monoFont,
    fontSize: 32,
    fontWeight: "800",
    marginTop: spacing.xs,
  },
  netHint: {
    color: "#94A3B8",
    fontSize: 12,
    marginTop: spacing.xs,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "stretch",
    marginTop: spacing.lg,
    gap: 8,
  },
  metricCard: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    minHeight: 84,
  },
  metricIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  metricLabel: {
    color: "#CBD5E1",
    fontSize: 9.5,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    fontWeight: "800",
    marginBottom: 6,
    lineHeight: 12,
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: -0.2,
  },
  section: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  sectionTitle: {
    color: colors.onSurface,
    fontSize: 16,
    fontWeight: "800",
    marginBottom: spacing.md,
  },
  link: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  sectionSubtle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  supBalRow: {
    gap: spacing.md,
    paddingRight: spacing.lg,
  },
  supBalCard: {
    width: 260,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  supBalCardHealthy: {
    borderColor: colors.brandTertiary,
    backgroundColor: colors.brandTertiary,
  },
  supBalCardMuted: {
    backgroundColor: colors.surfaceSecondary,
  },
  supBalCardDanger: {
    borderColor: colors.danger,
    backgroundColor: "#FEE2E2",
  },
  supBalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  supBalAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  supBalAvatarText: {
    fontWeight: "900",
    color: colors.brandPrimary,
    fontSize: 15,
  },
  supBalName: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
  },
  supBalRole: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  supBalBigLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 4,
  },
  supBalBigAmt: {
    fontSize: 24,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
  },
  supBalGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 8,
  },
  supBalCell: {
    width: "50%",
    paddingVertical: 4,
  },
  supBalCellLbl: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  supBalCellVal: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  supBalCta: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
  actionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  actionTile: {
    width: "47%",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionIconText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "800",
  },
  actionLabel: {
    color: colors.onSurface,
    fontSize: 13,
    fontWeight: "700",
  },
  customerRow: {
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
  customerCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  customerCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  customerCardBottom: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  custAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  custAvatarText: { color: "#FFFFFF", fontWeight: "800", fontSize: 18 },
  phoneLink: {
    fontSize: 12,
    color: colors.brandPrimary,
    fontWeight: "700",
    marginTop: 2,
  },
  tripBadge: {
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
  tripBadgeValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.brand,
  },
  tripBadgeLabel: {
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
  customerName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  customerSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  customerAmt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    marginBottom: spacing.xs,
  },
  emptyText: { color: colors.muted, fontSize: 13, marginBottom: spacing.md },
  emptyCta: {
    alignSelf: "flex-start",
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "700" },
  manageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  manageIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  manageIconText: { color: colors.brand, fontSize: 18, fontWeight: "800" },
  manageLabel: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  manageHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  searchWrap: {
    marginHorizontal: spacing.lg,
    marginTop: -spacing.md,
    marginBottom: spacing.sm,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.onSurface,
    fontWeight: "600",
    paddingVertical: 2,
  },
  searchClear: {
    padding: 2,
    marginLeft: 4,
  },
  searchGroup: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  tripTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  tripCust: {
    flex: 1,
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  tripAmt: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontFamily: monoFont,
  },
  tripMeta: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    marginTop: 3,
  },
  payIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.successBg,
    alignItems: "center",
    justifyContent: "center",
  },
  followTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  followCount: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: radius.pill,
    marginLeft: 2,
  },
  followCountText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "900",
  },
  followRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  followBell: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  followBalanceCol: {
    alignItems: "flex-end",
  },
  followBalance: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "900",
  },
  followBalanceLabel: {
    fontSize: 10,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },

});
