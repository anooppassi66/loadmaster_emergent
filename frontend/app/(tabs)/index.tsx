import { useFocusEffect, useRouter } from "expo-router";
import { GettingStartedCard } from "../../src/GettingStartedCard";
import { SiteSkyline } from "../../src/SiteSkyline";
import { HeroChartArt } from "../../src/HeroChartArt";
import { fmtDate } from "../../src/dateFormat";
import { paymentMetaLine } from "../../src/paymentMeta";
import { EmptyScene, HomeToday } from "../../src/HomeToday";
import { setStatusBarStyle } from "expo-status-bar";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import {
  formatCurrency,
  formatDate,
  getActiveTenantId,
  getAllCustomerBalances,
  getDashboardTotals,
  getSupplierLedger,
  listSuppliers,
  getMyAdminScope,
  listCreditNotes,
  listQuotes,
  creditNotesForPnL,
  getSupervisorBalance,
  listAdmins,
  listMaterials,
  listPayments,
  listPendingAdmins,
  listPublishedTrips,
  listTrips,
  listPendingPurchaseBills,
  listMyUnreadNotifications,
  listUsers,
  listVehicles,
  setActiveTenantId,
} from "../../src/store";
import type { CustomerBalance } from "../../src/store";
import { SupervisorSelfCard } from "../../src/SupervisorSelfCard";
import type { CreditNote, Payment, Trip, User } from "../../src/types";
import { colors, monoFont, radius, softCard, spacing } from "../../src/theme";
import { apiGetBusinessSettings, apiBackfillPaymentSerials } from "../../src/api";
import { CustomerRowMenu } from "../../src/CustomerRowMenu";
import { HomeSmartBanner } from "../../src/HomeSmartBanner";
import { Gstr1Reminder } from "../../src/Gstr1Reminder";
import { WelcomeCard } from "../../src/WelcomeCard";
import { TenantSwitchSheet } from "../../src/TenantSwitchSheet";
import { ActionSheet } from "../../src/ActionSheet";
import { NotesFab } from "../../src/NotesFab";
import { useToast } from "../../src/Toast";
import { useAuth, hasAccess } from "../../src/auth";
import { useIsSupplier } from "../../src/useIsSupplier";
import { shouldShowGstReminder } from "../../src/gstReminder";
import { isPlanEndingSoon } from "../../src/SubscriptionManager";
import { fullResync, useSyncedLoader } from "../../src/sync";
import { Bone, ListSkeleton } from "../../src/ListSkeleton";
import { SuperAdminCenter } from "../../src/SuperAdminCenter";
import { isGstCustomer } from "../../src/CustomerDetailsCard";
import { CountUpText } from "../../src/CountUpText";


/** Home amounts: drop a trailing ".00" (paise kept only when present). */
// Home shows whole rupees (paise stay on invoices/PDFs).
const homeAmt = (n: number) => formatCurrency(Math.round(n)).replace(/\.00$/, "");

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [monthCn, setMonthCn] = useState<{ count: number; total: number; list: CreditNote[] }>({ count: 0, total: 0, list: [] });
  const [cnSheetOpen, setCnSheetOpen] = useState(false);
  const [totals, setTotals] = useState({
    totalDebit: 0,
    totalCredit: 0,
    net: 0,
    tripCount: 0,
    customerCount: 0,
  });
  const [customers, setCustomers] = useState<CustomerBalance[]>([]);
  // Customer card three-dot menu (same actions as the Customers tab).
  const [menuRow, setMenuRow] = useState<CustomerBalance | undefined>();
  const [allCustomers, setAllCustomers] = useState<CustomerBalance[]>([]);
  const [allPayments, setAllPayments] = useState<Payment[]>([]);
  // Payables: total we owe suppliers + how many suppliers are still unpaid.
  const [payables, setPayables] = useState({ total: 0, due: 0, suppliers: 0 });
  const [moreOpen, setMoreOpen] = useState(false);
  const [vehCount, setVehCount] = useState(0);
  const winWidth = useWindowDimensions().width;
  // Navy Home header → light status-bar icons while Home is focused.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(headerCompact.current ? "dark" : "light");
    }, []),
  );
  const [refreshing, setRefreshing] = useState(false);
  // Never a factory default like "LoadMaster" (client request, Oct
  // 2026): starts empty, a skeleton shows until the tenant's real
  // business name arrives (or the last-known cached brand — offline
  // opens stay correct too).
  const [businessName, setBusinessName] = useState("");
  const [bizLoaded, setBizLoaded] = useState(false);
  const [logo, setLogo] = useState<string | undefined>();
  const [logoFailed, setLogoFailed] = useState(false);
  const { user: me } = useAuth();
  // Notes FAB shrinks to a circle while scrolling down, grows back on scroll up.
  const [fabCollapsed, setFabCollapsed] = useState(false);
  const lastY = useRef(0);
  // Collapsing header: 0 → 1 over the first 90px of scroll drives a
  // smooth navy → white compact transition (JS-driven: colours + height).
  const scrollY = useRef(new Animated.Value(0)).current;
  const hc = scrollY.interpolate({ inputRange: [0, 90], outputRange: [0, 1], extrapolate: "clamp" });
  // Colours switch later and faster (50→100px): while the navy hero
  // slides under the still-navy header there's no muddy half-grey state.
  const hcc = scrollY.interpolate({ inputRange: [50, 100], outputRange: [0, 1], extrapolate: "clamp" });
  const titleColor = hcc.interpolate({ inputRange: [0, 1], outputRange: [colors.onBrand, colors.onSurface] });
  const logoSize = hc.interpolate({ inputRange: [0, 1], outputRange: [44, 34] });
  const headerCompact = useRef(false);
  const onHomeScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    // Status-bar icons follow the header colour.
    const compact = y > 75;
    if (compact !== headerCompact.current) {
      headerCompact.current = compact;
      setStatusBarStyle(compact ? "dark" : "light");
    }
    const dy = y - lastY.current;
    lastY.current = y;
    if (y < 40) setFabCollapsed(false);
    else if (dy > 6) setFabCollapsed(true);
    else if (dy < -6) setFabCollapsed(false);
  };
  const onScrollAnimated = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
    useNativeDriver: false,
    listener: onHomeScroll,
  });
  const isSupplier = useIsSupplier();
  const isSuperAdmin = me?.role === "super_admin";
  const toast = useToast();
  const [admins, setAdmins] = useState<User[]>([]);
  const [activeTenant, setActiveTenantState] = useState<string | null>(null);
  const [showTenantPicker, setShowTenantPicker] = useState(false);
  // Super Admin Dashboard mode: Home shows ONLY the platform-level
  // Super Admin panel (no tenant balances / quick actions / customers).
  const [saDashboardState, setSaDashboard] = useState(true);
  // Dashboard mode applies ONLY to the Super Admin — other roles always
  // see the normal Home (fix: default `true` was blanking Admin Home).
  const saDashboard = isSuperAdmin && saDashboardState;
  // Super Admin lands on the Dashboard by default — the first load clears
  // any remembered tenant so the dashboard shows platform-wide data.
  const saFirstLoad = useRef(true);
  const [gstReminderActive, setGstReminderActive] = useState(false);
  const [pendingPurchaseCount, setPendingPurchaseCount] = useState(0);
  const [pendingAdminCount, setPendingAdminCount] = useState(0);
  // Super Admin Command Center data: the pending admins list (not just
  // the badge count) and every trip across tenants (this-month trip
  // counts per admin in the Tenants overview).
  const [pendingAdmins, setPendingAdmins] = useState<User[]>([]);
  const [allTripsList, setAllTripsList] = useState<Trip[]>([]);
  // Supervisor headcount for the Command Center platform-stats row.
  const [supervisorCount, setSupervisorCount] = useState(0);
  // Full users list for the Command Center insights (Active Users card,
  // Recent Users). Loaded only for super_admin.
  const [saUsers, setSaUsers] = useState<User[]>([]);
  const [inAppNotifCount, setInAppNotifCount] = useState(0);
  // Driver quick-action bottom sheet (New Driver / Driver Performance).
  // Live count of trips in "new"/"loading" shown as a badge on the
  // Trip Overview quick-action tile.
  const [newTripCount, setNewTripCount] = useState(0);
  // Supervisor-only: remaining wallet balance shown as an "Advance"
  // card above the Quick Actions. Populated only when the current
  // user is a supervisor; ignored for admins/super admins.
  const [supAdvance, setSupAdvance] = useState<{
    total: number;
    remaining: number;
  }>({ total: 0, remaining: 0 });
  // Advance-give chooser. Lets the admin pick Supervisor Advance vs
  // Driver Advance; both options open the Advances page filtered to
  // the selected mode where cards have inline Give/Settle popups.

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  // (Oct 2026, client request): "first" means FIRST EVER on this
  // install — once data has loaded, the skeleton never appears again
  // (not on tab switches, not on cold starts with a warm cache).
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem("gsm:home_loaded_once")
      .then((v) => {
        if (v) setFirstLoadDone(true);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const [
      t,
      c,
      _trips,
      pays,
      _mats,
      _vehs,
      ads,
      active,
    ] = await Promise.all([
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
    // Credit notes issued this month (dashboard hint under the hero).
    {
      // Local month (IST), not UTC — matches the sheet title.
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      // Only customer-linked CNs feed Total Credit → count the same ones.
      const mine = creditNotesForPnL(await listCreditNotes(), await listQuotes()).filter((c) => c.customerId && c.date.startsWith(ym));
      setMonthCn({ count: mine.length, total: mine.reduce((s, c) => s + (Number(c.total) || 0) - (Number(c.refunded) || 0), 0), list: mine });
    }
    setAllCustomers(c);
    setAllPayments(pays);
    if (me?.role !== "supervisor") {
      try {
        const sups = await listSuppliers();
        const bals = await Promise.all(sups.map(async (s) => (await getSupplierLedger(s.id)).toPay));
        const owed = bals.filter((b) => b > 0.004);
        setPayables({ total: owed.reduce((a, b) => a + b, 0), due: owed.length, suppliers: sups.length });
      } catch {
        /* keep last payables; never block the rest of Home */
      }
    }
    setAdmins(ads);
    if (isSuperAdmin && saFirstLoad.current) {
      saFirstLoad.current = false;
      if (active) await setActiveTenantId(null);
      setActiveTenantState(null);
    } else {
      setActiveTenantState(active);
    }
    // Count trips sitting in the pre-loading stages ("new" / "loading")
    // so the Trip Overview quick-action tile can show a live badge.
    // listTrips (all statuses) rather than listPublishedTrips since
    // "new" trips are excluded from the published ledger by design.
    const allTrips = await listTrips();
    setAllTripsList(allTrips);
    setNewTripCount(
      allTrips.filter(
        (tr) => tr.status === "new" || tr.status === "loading",
      ).length,
    );
    // Trips/materials/vehicles are still fetched for warm cache and
    // future use, but Home no longer renders them after the search
    // bar was removed (Sep 2026).
    void _trips;
    void _mats;
    setVehCount(_vehs.length);
    // Admin / Super Admin see the GST monthly reminder from the 14th onward.
    // IMPORTANT: use `getMyAdminScope()` here so the dismiss key matches
    // the one written from the Notifications page. Using the raw active
    // tenant id caused the bell badge to stay lit even after the reminder
    // was dismissed.
    if (me?.role !== "supervisor") {
      const gstScope = await getMyAdminScope();
      setGstReminderActive(await shouldShowGstReminder(gstScope));
    } else {
      setGstReminderActive(false);
    }
    // Missing-bill reminder retired — bill photo is now required at
    // save time on Add Trip, so this list is always empty.
    if (me?.role !== "supervisor") {
      const pend = await listPendingPurchaseBills();
      setPendingPurchaseCount(pend.length);
    } else {
      setPendingPurchaseCount(0);
    }
    // Only the Super Admin cares about pending admin registrations.
    if (me?.role === "super_admin") {
      const pendAds = await listPendingAdmins();
      setPendingAdmins(pendAds);
      setPendingAdminCount(pendAds.length);
      try {
        const us = await listUsers();
        setSaUsers(us);
        setSupervisorCount(
          us.filter((u) => u.role === "supervisor").length,
        );
      } catch {
        setSaUsers([]);
        setSupervisorCount(0);
      }
    } else {
      setPendingAdmins([]);
      setPendingAdminCount(0);
      setSaUsers([]);
      setSupervisorCount(0);
    }
    // In-app system notifications (draft trip / follow-up cleared etc.)
    try {
      const unread = await listMyUnreadNotifications();
      setInAppNotifCount(unread.length);
    } catch {
      setInAppNotifCount(0);
    }
    // Supervisor-only: pull the remaining wallet balance so the
    // "Advance" card at the top of the Quick Actions section can
    // show a live number. Zeroed out for admin/super_admin so the
    // card is only rendered for supervisors.
    if (me?.role === "supervisor" && me?.id) {
      try {
        const bal = await getSupervisorBalance(me.id);
        setSupAdvance({ total: bal.totalAdvance, remaining: bal.remaining });
      } catch {
        setSupAdvance({ total: 0, remaining: 0 });
      }
    } else {
      setSupAdvance({ total: 0, remaining: 0 });
    }
    setCustomers(
      // Dues first so an advance-heavy customer never hides a real due;
      // only when nobody owes do we fall back (→ "No pending dues").
      (c.some((x) => x.net > 0.004) ? c.filter((x) => x.net > 0.004) : c)
        .sort((a, b) => b.net - a.net)
        .slice(0, 6),
    );
    // NOTE: firstLoadDone is set by the focus-effect chain (after
    // fullResync + load), NOT here — the auth-hydration load() alone
    // must not mark the page ready while the backend pull is still
    // running (client request, Oct 2026).
    try {
      const scope = await getMyAdminScope();
      // Super Admin viewing a tenant: brand = THAT admin's business, never
      // the Super Admin's own. All Tenants / Dashboard keep the SA's own.
      const brandUser =
        me?.role === "super_admin" && scope
          ? ads.find((a) => a.id === scope)
          : me;
      // The signed-in user's registered business name is already in the
      // auth payload — paint it instantly without waiting for the
      // settings fetch (never the "LoadMaster" default, never a
      // skeleton flash when the name is already known).
      const eagerName = (brandUser?.businessName || "").trim();
      if (eagerName) setBusinessName(eagerName);
      // Instant paint from the last-known brand for this tenant while
      // the backend answers — no default name is ever shown.
      try {
        const raw = await AsyncStorage.getItem("gsm:brand_cache");
        const map = raw ? JSON.parse(raw) : {};
        const cached = map[scope || "default"];
        if (cached?.name) {
          setBusinessName(cached.name);
          setLogo(cached.logo);
          setLogoFailed(false);
        }
      } catch {
        /* cache is best-effort */
      }
      const s = await apiGetBusinessSettings(scope);
      // A newer tenant switch started meanwhile — don't overwrite its brand.
      if (scope !== (await getMyAdminScope())) return;
      // Prefer the tenant's business settings; fall back to the admin's
      // registered `user.businessName` (captured on the register-admin
      // screen) so newly approved admins never see the "Your Business
      // Name" placeholder — the name they entered on signup shows up
      // as soon as they log in.
      const fromSettings = (s.businessName || "").trim();
      const fromUser = (brandUser?.businessName || brandUser?.name || "").trim();
      const name = fromSettings || fromUser;
      setBusinessName(name);
      setLogo(s.logo || undefined);
      setLogoFailed(false);
      try {
        const raw = await AsyncStorage.getItem("gsm:brand_cache");
        const map = raw ? JSON.parse(raw) : {};
        map[scope || "default"] = { name, logo: s.logo || undefined };
        await AsyncStorage.setItem("gsm:brand_cache", JSON.stringify(map));
      } catch {
        /* cache is best-effort */
      }
    } catch {
      // offline — keep whatever the brand cache gave us
    } finally {
      setBizLoaded(true);
    }
  }, [me?.role, me?.businessName, me?.id]);

  useFocusEffect(
    useCallback(() => {
      // Full resync on every focus so the Home dashboard mirrors the
      // cloud regardless of local cache staleness. Then load().
      (async () => {
        try { await fullResync(); } catch { /* offline */ }
        // Idempotent housekeeping: any legacy payment without a stored
        // serial gets its real per-customer number (Oct 2026).
        apiBackfillPaymentSerials()
          .then((r) => { if (r?.updated) load(); })
          .catch(() => {});
        // Ready only AFTER the sync + load chain completes — the hero
        // shows a skeleton until then, never a misleading ₹0 / 0 trips.
        try { await load(); } finally {
          setFirstLoadDone(true);
          // First successful load is the ONLY time the skeleton shows;
          // remember it so tab switches / restarts paint instantly.
          AsyncStorage.setItem("gsm:home_loaded_once", "1").catch(() => {});
        }
      })();
    }, [load]),
  );
  // Re-run load whenever the `load` callback identity changes (e.g. the
  // auth context finishes hydrating and `me` transitions from undefined
  // → the signed-in user). Without this, Home stays stuck on the pre-auth
  // state until the next poll tick or tab-focus.
  useEffect(() => {
    load();
  }, [load]);
  // Multi-device live sync: refetch instantly when any device pushes a
  // change (Admin approves a supervisor's trip, Wallet advance added on
  // another device, new customer, payment, etc.).
  useSyncedLoader(load);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const custName = useCallback(
    (cid: string) =>
      allCustomers.find((cb) => cb.customer.id === cid)?.customer.name || "—",
    [allCustomers],
  );

  // Ledger-based summary (client spec, Jun 2026): every customer's
  // final ledger balance lands in exactly ONE bucket by customer
  // type, so GST Outstanding + BOS Outstanding = To Collect.
  const owed = (gst: boolean) =>
    allCustomers
      .filter((c) => isGstCustomer(c.customer) === gst)
      .reduce((a, c) => a + (c.net > 0 ? c.net : 0), 0);
  const summaryCustIds = new Set(allCustomers.map((cb) => cb.customer.id));
  const summary = {
    gstOut: owed(true),
    bosOut: owed(false),
    toCollect: owed(true) + owed(false),
    received: allPayments
      .filter((p) => summaryCustIds.has(p.customerId))
      .reduce((a, p) => a + (Number(p.amount) || 0), 0),
  };
  // Overdue receivables (credit-note aware).
  return (
    <View style={styles.root}>
      {/* Fixed header — brand row stays pinned while the page scrolls.
          The navy gradient paints edge-to-edge behind the status bar
          (inset padding lives INSIDE the header, not on the root) so no
          white strip shows at the top of the phone. For supervisors the
          sub-line shows their own name instead of the generic
          "Business Ledger". */}
      <Animated.View
        style={[
          styles.fixedHeader,
          {
            backgroundColor: hcc.interpolate({ inputRange: [0, 1], outputRange: [colors.brandHero, colors.surface] }),
            paddingTop: hc.interpolate({ inputRange: [0, 1], outputRange: [insets.top + spacing.md, insets.top + 6] }),
            paddingBottom: hc.interpolate({ inputRange: [0, 1], outputRange: [spacing.sm, 6] }),
          },
          me?.role === "supervisor" && styles.fixedHeaderRounded,
          me?.role === "supervisor" && {
            borderBottomLeftRadius: hc.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }),
            borderBottomRightRadius: hc.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }),
          },
        ]}
      >
        {/* Hairline that fades in with the compact white state. */}
        <Animated.View pointerEvents="none" style={[styles.headerHairline, { opacity: hcc }]} />
        <View style={styles.heroBrandRow}>
          <Pressable
            testID="home-logo-edit"
            onPress={() => router.push("/profile")}
            hitSlop={6}
            style={styles.logoWrap}
          >
            <Animated.View style={{ width: logoSize, height: logoSize, borderRadius: 22, overflow: "hidden" }}>
            {logo && !logoFailed ? (
              <Image
                source={{ uri: logo }}
                style={[styles.heroLogo, styles.heroLogoFill]}
                resizeMode="contain"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <Animated.View
                style={[
                  styles.heroLogo,
                  styles.heroLogoFill,
                  styles.logoPlaceholder,
                  { backgroundColor: hcc.interpolate({ inputRange: [0, 1], outputRange: ["rgba(255,255,255,0.15)", colors.brandTertiary] }) },
                ]}
                testID="home-logo-initial"
              >
                {businessName ? (
                  <Animated.Text style={[styles.logoInitial, { color: titleColor }]}>
                    {businessName.trim().charAt(0).toUpperCase()}
                  </Animated.Text>
                ) : (
                  <Ionicons name="image-outline" size={20} color={colors.muted} />
                )}
              </Animated.View>
            )}
            </Animated.View>
          </Pressable>
          <View style={{ flex: 1 }}>
            {!bizLoaded && !businessName ? (
              /* Skeleton bar while the tenant's brand loads — never a
                 default "LoadMaster" label (client request, Oct 2026). */
              <Bone
                style={{
                  width: 150,
                  height: 18,
                  backgroundColor: "rgba(255,255,255,0.18)",
                }}
              />
            ) : businessName ? (
              <Animated.Text
                style={[styles.heroBrand, { color: titleColor, fontSize: hc.interpolate({ inputRange: [0, 1], outputRange: [17, 16] }) }]}
                numberOfLines={1}
                testID="home-business-name"
              >
                {businessName}
              </Animated.Text>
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
                <Animated.Text
                  style={[
                    styles.heroBrand,
                    styles.heroBrandPlaceholder,
                    { color: hcc.interpolate({ inputRange: [0, 1], outputRange: ["rgba(255,255,255,0.7)", colors.muted] }) },
                  ]}
                  numberOfLines={1}
                >
                  Your Business Name
                </Animated.Text>
              </Pressable>
            )}
            <Animated.View
              style={{
                opacity: hc.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] }),
                maxHeight: hc.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }),
                overflow: "hidden",
              }}
            >
            {me?.role === "supervisor" ? (
              <Text style={styles.heroSub} numberOfLines={1}>
                {`👷 ${me?.name || "Supervisor"} · ${fmtDate(new Date())}`}
              </Text>
            ) : (
              <Text style={styles.heroSub} numberOfLines={1} testID="home-date">
                {[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date().getDay()], ", ", fmtDate(new Date())]}
              </Text>
            )}
            </Animated.View>
          </View>
          <Pressable
            testID="home-followups-bell"
            onPress={() => router.push("/notifications")}
            hitSlop={8}
          >
            <Animated.View
              style={[
                styles.bellBtn,
                {
                  backgroundColor: hcc.interpolate({ inputRange: [0, 1], outputRange: ["rgba(255,255,255,0.12)", colors.surfaceSecondary] }),
                  transform: [{ scale: hc.interpolate({ inputRange: [0, 1], outputRange: [1, 0.9] }) }],
                },
              ]}
            >
            {/* Icon cross-fades white → dark with the header. */}
            <Animated.View style={{ opacity: hcc.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }}>
              <Ionicons name="notifications-outline" size={22} color={colors.onBrand} />
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, styles.bellIconCenter, { opacity: hcc }]}>
              <Ionicons name="notifications-outline" size={22} color={colors.onSurface} />
            </Animated.View>
            {(() => {
              const followUps = allCustomers.filter(
                (cb) => cb.customer.followUp,
              ).length;
              // Reminders that aren't follow-ups — GST due, pending
              // purchase bills, admin approvals, tenant plan expiry
              // (≤7 days, Super Admin only), in-app notifications.
              // New-trip count is NOT shown here (it already lives on
              // the Trip Overview tile — per user feedback the blue
              // bell badge looked noisy).
              const expiringPlans = isSuperAdmin
                ? admins.filter(isPlanEndingSoon).length
                : 0;
              const otherCount =
                (gstReminderActive ? 1 : 0) +
                (pendingPurchaseCount > 0 ? 1 : 0) +
                pendingAdminCount +
                expiringPlans +
                inAppNotifCount;
              // Split badges: amber = customer follow-ups, red = other
              // reminders. Each number means exactly one thing.
              return (
                <View style={styles.bellBadgeRow} pointerEvents="none">
                  {followUps > 0 ? (
                    <View
                      style={[styles.bellBadge, styles.bellBadgeFollowUp]}
                      testID="bell-badge-followups"
                    >
                      <Text style={styles.bellBadgeText}>{followUps}</Text>
                    </View>
                  ) : null}
                  {otherCount > 0 ? (
                    <View style={styles.bellBadge} testID="bell-badge-other">
                      <Text style={styles.bellBadgeText}>{otherCount}</Text>
                    </View>
                  ) : null}
                </View>
              );
            })()}
            </Animated.View>
          </Pressable>
        </View>
      </Animated.View>

      <ScrollView
        onScroll={onScrollAnimated}
        scrollEventThrottle={16}
        // No bottom padding: the skyline is the last element and its road
        // sits flush on the tab bar. flexGrow + marginTop:auto keep it
        // pinned to the bottom when the content is short.
        contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} />}
      >
        {/* Scrollable hero body — stats only (admin / super admin). The
            brand row lives in the fixed header above so it never scrolls
            away. Supervisors skip this block entirely so no empty dark
            strip appears under the pinned header. */}
        {/* Connected hero — the navy header flows into this block (same
            colour, rounded bottom) so header + money summary read as ONE
            surface. GST / BOS sit in a quiet 2-column row inside it. */}
        {me?.role !== "supervisor" ? (
        <View>
        <View style={[styles.heroBlock, saDashboard && { paddingBottom: spacing.lg, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 }]}>
          {/* Navy backdrop above the hero so iOS pull-down bounce never shows a grey gap. */}
          <View pointerEvents="none" style={styles.heroBounce} />
          {/* Faint growth-chart line-art, right side only; fades with the
              money summary on scroll. Hidden on very narrow phones. */}
          {!saDashboard && winWidth > 330 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.heroArt,
                { opacity: scrollY.interpolate({ inputRange: [0, 20, 140], outputRange: [1, 1, 0], extrapolate: "clamp" }) },
              ]}
            >
              <HeroChartArt width={Math.min(200, winWidth * 0.5)} height={74} />
            </Animated.View>
          ) : null}
          {isSuperAdmin ? (
            <Pressable
              testID="home-tenant-switcher"
              onPress={() => setShowTenantPicker(true)}
              style={styles.tenantPill}
            >
              <Ionicons name="swap-horizontal" size={14} color={colors.onBrand} />
              <Text style={styles.tenantPillLabel}>Managing:</Text>
              <Text style={styles.tenantPillValue} numberOfLines={1}>
                {saDashboard
                  ? "Super Admin Dashboard"
                  : activeTenant
                    ? admins.find((a) => a.id === activeTenant)?.name ||
                      "Unknown admin"
                    : "All Tenants"}
              </Text>
              <Ionicons name="chevron-down" size={14} color={colors.onBrand} />
            </Pressable>
          ) : null}
          {saDashboard ? null : !firstLoadDone ? (
            /* Skeleton while the first sync+load is in flight — never
               flash ₹0 before the backend has answered. */
            <View>
              <Bone style={{ width: 90, height: 10, backgroundColor: "rgba(255,255,255,0.18)" }} />
              <Bone style={{ width: 180, height: 28, marginTop: 10, backgroundColor: "rgba(255,255,255,0.18)" }} />
              <Bone style={{ width: 200, height: 12, marginTop: 12, backgroundColor: "rgba(255,255,255,0.18)" }} />
            </View>
          ) : (
            // Scroll-following parallax: the money summary drifts up at
            // ~60% of scroll speed and softly fades/shrinks, so the white
            // sheet glides over it instead of it vanishing at once.
            <Animated.View
              style={{
                opacity: scrollY.interpolate({ inputRange: [0, 20, 140], outputRange: [1, 1, 0], extrapolate: "clamp" }),
                transform: [
                  { translateY: scrollY.interpolate({ inputRange: [-100, 0, 160], outputRange: [0, 0, 64], extrapolate: "clamp" }) },
                  { scale: scrollY.interpolate({ inputRange: [0, 160], outputRange: [1, 0.96], extrapolate: "clamp" }) },
                ],
              }}
            >
              <Pressable
                testID="home-receivables"
                onPress={() => router.push(`/(tabs)/customers?tab=all&t=${Date.now()}`)}
                style={({ pressed }) => [pressed && { opacity: 0.8 }]}
              >
                <View style={styles.heroLblRow}>
                  {/* Brand signature: short Tipper-Yellow bar. */}
                  <View style={styles.heroAccentBar} />
                  <Text style={styles.heroLbl}>To Collect</Text>
                </View>
                <CountUpText
                  style={[styles.heroAmt, winWidth <= 380 && { fontSize: 27 }, summary.toCollect <= 0 && { color: "rgba(255,255,255,0.75)" }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  testID="home-net-balance"
                  countKey="home-to-collect"
                  value={summary.toCollect}
                  format={homeAmt}
                />
              </Pressable>
              {/* GST / BOS split — secondary, one quiet line inside the hero. */}
              <View style={styles.splitLine}>
                <Pressable
                  testID="home-total-debit"
                  onPress={() => router.push(`/(tabs)/customers?tab=gst&t=${Date.now()}`)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.splitItem, pressed && { opacity: 0.7 }]}
                >
                  <View style={[styles.splitDot, { backgroundColor: "#93C5FD" }]} />
                  <Text style={styles.splitLbl}>GST</Text>
                  <Text style={[styles.splitAmt, winWidth <= 340 && { fontSize: 12 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} testID="home-gst-outstanding">{homeAmt(summary.gstOut)}</Text>
                  {winWidth > 340 ? <Ionicons name="chevron-forward" size={12} color="rgba(255,255,255,0.35)" /> : null}
                </Pressable>
                <View style={styles.splitDivider} />
                <Pressable
                  testID="home-bos-sales"
                  onPress={() => router.push(`/(tabs)/customers?tab=non_gst&t=${Date.now()}`)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.splitItem, pressed && { opacity: 0.7 }]}
                >
                  <View style={[styles.splitDot, { backgroundColor: "#FDBA74" }]} />
                  <Text style={styles.splitLbl}>BOS</Text>
                  <Text style={[styles.splitAmt, winWidth <= 340 && { fontSize: 12 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} testID="home-bos-outstanding">{homeAmt(summary.bosOut)}</Text>
                  {winWidth > 340 ? <Ionicons name="chevron-forward" size={12} color="rgba(255,255,255,0.35)" /> : null}
                </Pressable>
              </View>
            </Animated.View>
          )}
        </View>
        <View style={[styles.hero, !saDashboard && styles.heroSheet]}>
          {/* Cash flow row: Received | You'll Pay (suppliers, only if any). */}
          {!saDashboard && firstLoadDone ? (
            <View style={styles.cashRow}>
              <Pressable
                testID="home-total-credit"
                onPress={() => router.push("/received-payments")}
                style={({ pressed }) => [styles.cashCell, pressed && { opacity: 0.7 }]}
              >
                <View style={styles.cashLblRow}>
                  <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                  <Text style={styles.cashLbl}>Received</Text>
                  <Ionicons name="chevron-forward" size={13} color={colors.muted} />
                </View>
                {/* Same rows as the Received Payments list it opens. */}
                <CountUpText
                  style={[styles.cashAmt, { color: colors.success }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  countKey="home-received"
                  value={summary.received}
                  format={homeAmt}
                />
              </Pressable>
              {payables.suppliers > 0 ? (
                <>
                  <View style={styles.cashDivider} />
                  <Pressable
                    testID="home-payables"
                    onPress={() => router.push(`/(tabs)/customers?party=suppliers&t=${Date.now()}`)}
                    style={({ pressed }) => [styles.cashCell, pressed && { opacity: 0.7 }]}
                    accessibilityLabel="You'll Pay to suppliers"
                  >
                    <View style={styles.cashLblRow}>
                      <Ionicons name="arrow-up-circle" size={14} color={colors.warningStrong} />
                      <Text style={styles.cashLbl}>{"You'll Pay"}</Text>
                      <Ionicons name="chevron-forward" size={13} color={colors.muted} />
                    </View>
                    <CountUpText
                      testID="home-payables-total"
                      style={[styles.cashAmt, { color: payables.total > 0 ? colors.warningStrong : colors.muted }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      countKey="home-payables"
                      value={payables.total}
                      format={homeAmt}
                    />
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}
          {me?.role === "admin" ? (
            <GettingStartedCard
              businessDone={!me.needsBusinessSetup}
              customers={allCustomers.length}
              vehicles={vehCount}
              trips={totals.tripCount}
              showVehicles={me.permissions?.canAccessVehicles !== false}
            />
          ) : null}
        </View>
        </View>
        ) : null}

        {/* Super Admin Command Center — platform-level controls (pending
            approvals, expiring subscriptions, tenants overview) pinned
            to the top of Home. Rendered only for the super_admin role;
            admins/supervisors/drivers never see it. */}
        {/* Selected-tenant view shows ONLY that admin's business data —
            the Super Admin panel is hidden while a tenant is selected. */}
        {isSuperAdmin && !activeTenant ? (
          <SuperAdminCenter
            admins={admins}
            pendingAdmins={pendingAdmins}
            trips={allTripsList}
            activeTenant={activeTenant}
            dashboardMode={saDashboard}
            onSwitchTenant={async (id) => {
              setSaDashboard(false);
              await setActiveTenantId(id);
              setActiveTenantState(id);
              await load();
            }}
            onViewAllTenants={() => setShowTenantPicker(true)}
            supervisorCount={supervisorCount}
            payments={allPayments}
            users={saUsers}
            outstanding={Math.max(0, totals.net)}
            onChanged={load}
          />
        ) : null}

        {me?.role === "admin" || (isSuperAdmin && activeTenant) ? (
          <>
            <Gstr1Reminder />
            <HomeSmartBanner
              trips={allTripsList}
              me={me}
              hideSetup={
                me?.role === "admin" &&
                (!!me.needsBusinessSetup ||
                  !allCustomers.length ||
                  !totals.tripCount ||
                  (me.permissions?.canAccessVehicles !== false && !vehCount))
              }
            />
          </>
        ) : null}

        {/* Search bar removed per user request (Sep 2026) — Home stays
            focused on the balance hero + quick actions; full search
            remains available on the Trips and Customers tabs. */}

        {!saDashboard ? (
        <>
        {/* Supervisor: compact Advance/Wallet card + supervisor-specific
            Quick Actions (Add Trip, New Customer, Attendance, Expenses,
            Add Material, Add Vehicle, Add Driver). Admins/Super Admins
            see the classic Quick Actions grid below. */}
        {me?.role === "supervisor" ? (
          <>
            <View style={styles.section}>
              <Pressable
                testID="home-supervisor-advance"
                onPress={() => router.push(`/supervisor-balance/${me!.id}`)}
                style={({ pressed }) => [
                  styles.walletCard,
                  pressed && { opacity: 0.92 },
                ]}
              >
                <View style={styles.walletBadge}>
                  <MaterialCommunityIcons
                    name="wallet-outline"
                    size={26}
                    color="#2563EB"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.walletLabel}>MY WALLET</Text>
                  <Text style={styles.walletValue}>
                    ₹
                    {Math.round(supAdvance.remaining).toLocaleString("en-IN")}
                    .00
                  </Text>
                  <Text style={styles.walletHint}>
                    Advance received ₹
                    {Math.round(supAdvance.total).toLocaleString("en-IN")}.00
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={22} color="#2563EB" />
              </Pressable>
            </View>

            <View style={styles.section}>
              <SupervisorSelfCard me={me!} />
            </View>

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Quick Actions</Text>
              <View style={[styles.actionsGrid, styles.supGrid]}>
                <ActionTile
                  testID="home-sup-create-new-trip"
                  threeCol
                  iconSet="mdi"
                  iconName="clipboard-plus-outline"
                  label="New Trip"
                  onPress={() => router.push("/create-new-trip")}
                  iconColor="#2563EB"
                  disabled={!hasAccess(me, "canAccessTrips")}
                  disabledReason="Ask your admin to grant Trips access."
                />
                <ActionTile
                  testID="home-sup-trip-overview"
                  threeCol
                  iconSet="mdi"
                  iconName="clipboard-list-outline"
                  label="Trip Overview"
                  onPress={() => router.push("/trip-overview")}
                  iconColor="#7C3AED"
                  badge={newTripCount}
                  disabled={!hasAccess(me, "canAccessTrips")}
                  disabledReason="Ask your admin to grant Trips access."
                />
                <ActionTile
                  testID="home-sup-attendance"
                  threeCol
                  iconSet="ion"
                  iconName="calendar"
                  label="Attendance"
                  onPress={() => router.push("/attendance")}
                  iconColor="#7C3AED"
                  disabled={!hasAccess(me, "canMarkAttendance")}
                  disabledReason="Ask your admin to grant the Attendance permission."
                />
                <ActionTile
                  testID="home-sup-expenses"
                  threeCol
                  iconSet="mdi"
                  iconName="receipt"
                  label="Expenses"
                  onPress={() => router.push("/add-expense")}
                  iconColor="#DC2626"
                  disabled={!hasAccess(me, "canAddExpense")}
                  disabledReason="Ask your admin to grant the Expenses permission."
                />
                <ActionTile
                  testID="home-sup-add-material"
                  threeCol
                  iconSet="mdi"
                  iconName="cube-outline"
                  label="Add Material"
                  onPress={() => router.push("/add-material")}
                  iconColor={colors.warning}
                  disabled={!hasAccess(me, "canAccessMaterials")}
                  disabledReason="Ask your admin to grant Materials access."
                />
                <ActionTile
                  testID="home-sup-add-vehicle"
                  threeCol
                  iconSet="mdi"
                  iconName="truck"
                  label="Add Vehicle"
                  onPress={() => router.push("/add-vehicle")}
                  iconColor="#0EA5E9"
                  disabled={!hasAccess(me, "canAddVehicle")}
                  disabledReason="Ask your admin to grant the Add Vehicle permission."
                />
                <ActionTile
                  testID="home-sup-add-driver"
                  threeCol
                  iconSet="ion"
                  iconName="person-add"
                  label="Add Driver"
                  onPress={() => router.push("/add-driver")}
                  iconColor="#14B8A6"
                  disabled={!hasAccess(me, "canAddDriver")}
                  disabledReason="Ask your admin to grant the Add Driver permission."
                />
                <ActionTile
                  testID="home-sup-purchase-bills"
                  threeCol
                  iconSet="mdi"
                  iconName="file-document-outline"
                  label="Invoice Tracker"
                  onPress={() => router.push("/purchase-bills")}
                  iconColor="#0891B2"
                />
                <ActionTile
                  testID="home-sup-my-profile"
                  threeCol
                  iconSet="ion"
                  iconName="person-circle"
                  label="My Profile"
                  onPress={() => router.push("/profile")}
                  iconColor="#6366F1"
                />
              </View>
            </View>
          </>
        ) : (
        <>
        {/* Quick actions — 4-column × 2-row grid with soft pastel tiles.
            Each visible tile checks its permission gate first; hidden
            tiles are silently skipped so the grid stays symmetrical
            for any role. */}
        <View style={styles.sectionCard} testID="home-section-blue">
          <SectionTint tone="blue" />
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInRow]}>Quick Create</Text>
          </View>
          <View style={styles.actionsGrid}>
            {hasAccess(me, "canAccessTrips") ? (
              <ActionTile
                testID="home-action-create-new-trip"
                compact
                iconSet="mdi"
                iconName="truck-plus-outline"
                label="New Trip"
                onPress={() => router.push("/create-new-trip")}
                iconColor={colors.brand}
                highlight
              />
            ) : null}
            {hasAccess(me, "canAccessPayments") ? (
              <ActionTile
                testID="home-action-record-payment"
                compact
                iconSet="mdi"
                iconName="hand-coin-outline"
                label="Receive"
                onPress={() => router.push("/add-payment")}
                iconColor={colors.brand}
              />
            ) : null}
            {hasAccess(me, "canAccessQuotesInvoices") ? (
              <ActionTile
                testID="home-action-new-invoice"
                compact
                iconSet="mdi"
                iconName="file-document-outline"
                label="Invoice"
                onPress={() => router.push("/quote?type=invoice")}
                iconColor={colors.brand}
              />
            ) : null}
            {hasAccess(me, "canAccessExpenses") ? (
              <ActionTile
                testID="home-action-expenses"
                compact
                iconSet="mdi"
                iconName="cash-minus"
                label="Expense"
                onPress={() => router.push("/add-expense")}
                iconColor={colors.brand}
              />
            ) : null}
            {hasAccess(me, "canAddCustomer") ? (
              <ActionTile
                testID="home-action-add-customer"
                compact
                iconSet="mdi"
                iconName="account-plus-outline"
                label="Customer"
                onPress={() => router.push("/add-customer")}
                iconColor={colors.brand}
              />
            ) : null}
            {hasAccess(me, "canAccessExpenses") ? (
              <ActionTile
                testID="home-action-purchase-bill"
                compact
                iconSet="mdi"
                iconName="file-document-plus-outline"
                label="Purchase"
                onPress={() => router.push("/add-purchase-bill")}
                iconColor={colors.brand}
              />
            ) : null}
            {hasAccess(me, "canAccessTrips") ? (
              <ActionTile
                testID="home-action-trip-overview"
                compact
                iconSet="mdi"
                iconName="clipboard-account-outline"
                label="Trip Overview"
                onPress={() => router.push("/trip-overview")}
                iconColor={colors.brand}
                badge={newTripCount}
              />
            ) : null}
            <ActionTile
              testID="home-action-more"
              iconSet="ion"
              iconName="grid-outline"
              label="More"
              onPress={() => setMoreOpen(true)}
              iconColor={colors.brand}
              compact
            />
          </View>
        </View>
        {me?.role === "admin" && firstLoadDone && allTripsList.length === 0 ? (
          <WelcomeCard userId={me.id} />
        ) : null}
        </>
        )}

        {/* Today at a glance — sits right under Quick Create (admins). */}
        {me?.role !== "supervisor" ? (
          <View style={styles.sectionCard} testID="home-section-amber">
          <SectionTint tone="amber" />
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, styles.sectionTitleInRow]}>Today</Text>
            </View>
            <HomeToday
              trips={allTripsList}
              payments={allPayments}
              onOpenTrips={() => router.push("/(tabs)/trips")}
            />
          </View>
        ) : null}

        {/* Follow-ups moved to dedicated /notifications screen */}

        {/* Recent Trips section removed per user request (Jun 2026). Users can
            tap the Trips tab or "View all" on other cards to reach the full
            trip list. */}

        {me?.role !== "supervisor" ? (
        <>
        {/* Recent payments (last 3) — Admin/Super Admin only */}
        <View style={styles.sectionCard} testID="home-section-green">
          <SectionTint tone="green" />
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInRow]}>Recent Payments</Text>
            <Pressable
              testID="home-view-all-payments"
              style={{ minHeight: 44, justifyContent: "center" }}
              onPress={() => router.push("/received-payments")}
              hitSlop={8}
            >
              <Text style={styles.link}>View all</Text>
            </Pressable>
          </View>
          {!firstLoadDone && allPayments.length === 0 ? (
            <ListSkeleton rows={2} />
          ) : allPayments.length === 0 ? (
            <View style={styles.emptyRow}>
              <Text style={styles.emptyRowText}>No payments yet</Text>
              <Pressable
                testID="home-empty-add-payment"
                onPress={() => router.push("/add-payment")}
                hitSlop={8}
                style={styles.emptyRowLink}
              >
                <Text style={styles.link}>+ Add</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.listCard}>
            {[...allPayments]
              .sort((a, b) => {
                // Freshly recorded payment shows first, tie-break on date.
                const ca = a.createdAt || "";
                const cb = b.createdAt || "";
                if (ca !== cb) return ca < cb ? 1 : -1;
                return a.date < b.date ? 1 : -1;
              })
              .slice(0, 5)
              .map((p, idx) => (
                <Pressable
                  key={p.id}
                  testID={`home-recent-payment-${p.id}`}
                  onPress={() => router.push(`/customer/${p.customerId}`)}
                  style={({ pressed }) => [
                    styles.listRow,
                    idx > 0 && styles.listDivider,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View style={styles.payIcon}>
                    <Ionicons name="arrow-down-outline" size={16} color={colors.success} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.tripTopRow}>
                      <Text style={styles.tripCust} numberOfLines={1}>
                        {custName(p.customerId)}
                      </Text>
                      <Text style={[styles.tripAmt, { color: colors.success }]}>
                        +{homeAmt(p.amount)}
                      </Text>
                    </View>
                    <Text style={styles.tripMeta} numberOfLines={1}>
                      {paymentMetaLine(formatDate(p.date), p.method, p.note)}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        {/* Top dues — the few customers who owe the most (Zoho-style
            simple rows; the full list lives in the Customers tab). */}
        <View style={styles.sectionCard} testID="home-section-slate">
          <SectionTint tone="slate" />
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInRow]}>Top Dues</Text>
            <Pressable
              testID="home-view-all-customers"
              style={{ minHeight: 44, justifyContent: "center" }}
              onPress={() => router.push("/(tabs)/customers")}
              hitSlop={8}
            >
              <Text style={styles.link}>View all</Text>
            </Pressable>
          </View>
          {!firstLoadDone && customers.length === 0 ? (
            <ListSkeleton rows={2} />
          ) : customers.length === 0 ? (
            <View style={styles.listCard}>
              <EmptyScene title="No customers yet" hint="Add your first customer to start tracking trips and dues" />
              <Pressable
                testID="home-empty-add-customer"
                onPress={() => router.push("/add-customer")}
                hitSlop={8}
                style={styles.emptyRowLink}
              >
                <Text style={styles.link}>+ Add</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.listCard}>
              {customers.filter((c) => c.net > 0.004).slice(0, 5).map((c, idx) => (
                <Pressable
                  key={c.customer.id}
                  testID={`home-customer-row-${c.customer.id}`}
                  onPress={() => router.push(`/customer/${c.customer.id}`)}
                  onLongPress={() => setMenuRow(c)}
                  style={({ pressed }) => [styles.listRow, idx > 0 && styles.listDivider, pressed && { opacity: 0.7 }]}
                >
                  <View style={styles.dueAvatar}>
                    <Text style={styles.dueAvatarText}>{(c.customer.name || "?").charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.tripCust} numberOfLines={1}>{c.customer.name}</Text>
                    <Text style={styles.tripMeta} numberOfLines={1}>
                      {[
                        c.tripCount ? `${c.tripCount} trip${c.tripCount === 1 ? "" : "s"}` : "",
                        c.invoiceCount ? `${c.invoiceCount} billed` : "",
                        c.pendingGstCount ? `${c.pendingGstCount} GST pending` : "",
                      ].filter(Boolean).join(" · ") || ((c.customer.openingBalance || 0) > 0 ? "Opening balance" : "Balance due")}
                    </Text>
                  </View>
                  <Text style={[styles.tripAmt, { color: colors.error }]}>{homeAmt(c.net)}</Text>
                </Pressable>
              ))}
              {customers.every((c) => c.net <= 0.004) ? (
                <EmptyScene title="No pending dues" hint="Every customer is fully paid" />
              ) : null}
            </View>
          )}
        </View>

        {/* Manage rows moved to /manage screen (Quick Actions → Manage) */}
        </>
        ) : null}
        </>
        ) : null}
        {/* Decorative site skyline — calm end of the page. */}
        <View style={{ flexGrow: 1, minHeight: spacing.sm }} />
        <SiteSkyline height={170} />
      </ScrollView>
      {isSuperAdmin ? (
        <TenantSwitchSheet
          visible={showTenantPicker}
          onClose={() => setShowTenantPicker(false)}
          selectedId={saDashboard ? "__sa_dashboard__" : activeTenant || "__all__"}
          admins={admins}
          initialPinned={(me as any)?.pinnedTenantIds}
          onSelect={async (id) => {
            if (id === "__sa_dashboard__") {
              setSaDashboard(true);
              await setActiveTenantId(null);
              setActiveTenantState(null);
              await load();
              return;
            }
            setSaDashboard(false);
            const next = id === "__all__" ? null : id;
            await setActiveTenantId(next);
            setActiveTenantState(next);
            await load();
          }}
        />
      ) : null}

      <CustomerRowMenu
        testIDPrefix="home-customer"
        row={menuRow}
        onClose={() => setMenuRow(undefined)}
        onChanged={load}
        isSupervisor={me?.role === "supervisor"}
      />

      <ActionSheet
        testID="home-cn-sheet"
        visible={cnSheetOpen}
        onClose={() => setCnSheetOpen(false)}
        title={`Credit Notes · ${new Date().toLocaleString("en-IN", { month: "long", year: "numeric" })}`}
        subtitle={`${monthCn.count} issued · ${homeAmt(monthCn.total)} (included in Total Credit)`}
        actions={monthCn.list.map((c) => ({
          key: c.id,
          label: `${c.number} · ${c.billToName} · −\u00A0${homeAmt(Number(c.total) || 0)}`,
          ionicon: "receipt-outline",
          tone: "default" as const,
          testID: `home-cn-item-${c.id}`,
          onPress: () => {
            setCnSheetOpen(false);
            router.push((c.customerId ? `/customer/${c.customerId}?highlight=${c.invoiceId}` : "/invoices") as any);
          },
        }))}
      />
      {/* Advance Give — step 1: pick Supervisor vs Driver.
          Each option opens a filtered view of the Advances page so the
          admin sees only the relevant cards. */}
      <ActionSheet
        testID="home-more-sheet"
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More Actions"
        actions={[
          ...(hasAccess(me, "canAccessTrips")
            ? [
                {
                  key: "add-trip",
                  label: "Manual Trip Entry",
                  ionicon: "add-circle-outline",
                  tone: "brand" as const,
                  testID: "home-action-add-trip",
                  section: "TRIPS",
                  hint: "Record a finished trip yourself",
                  onPress: () => router.push("/add-trip"),
                },
              ]
            : []),
          ...(hasAccess(me, "canAccessDrivers")
            ? [
                {
                  key: "drivers",
                  label: "Drivers",
                  ionicon: "car-outline",
                  tone: "brand" as const,
                  testID: "home-action-driver",
                  section: "STAFF",
                  hint: "Driver attendance, advance",
                  onPress: () => router.push("/(tabs)/drivers"),
                },
              ]
            : []),
          ...(me?.role === "admin"
            ? [
                {
                  key: "supervisors",
                  label: "Supervisors",
                  ionicon: "briefcase-outline",
                  tone: "brand" as const,
                  testID: "home-action-supervisors",
                  section: "STAFF",
                  hint: "Salary, attendance, advance",
                  onPress: () => router.push("/users"),
                },
              ]
            : []),
          ...(hasAccess(me, "canAccessQuotesInvoices")
            ? [
                {
                  key: "invoices",
                  label: "Invoices",
                  ionicon: "documents-outline",
                  tone: "brand" as const,
                  testID: "home-invoices-shortcut",
                  section: "SALES",
                  hint: "See all invoices and their status",
                  onPress: () => router.push("/invoices"),
                },
              ]
            : []),
          ...(isSupplier && hasAccess(me, "canAccessQuotesInvoices")
            ? [
                {
                  key: "quotation",
                  label: "Quotation",
                  ionicon: "reader-outline",
                  tone: "brand" as const,
                  testID: "home-action-quotation",
                  section: "SALES",
                  hint: "Create and share price quotes",
                  onPress: () => router.push("/quotes"),
                },
              ]
            : []),
          {
            key: "manage",
            label: "All Settings & Reports",
            ionicon: "settings-outline",
            tone: "brand" as const,
            testID: "home-action-manage",
            section: "MORE",
            hint: "Business, users, reports",
            onPress: () => router.push("/manage"),
          },
        ]}
      />

      {/* Notes FAB → Sites (Admin + Supervisor) / Bank Accounts (Admin). */}
      {me?.role === "admin" || me?.role === "supervisor" ? (
        <NotesFab
          collapsed={fabCollapsed}
          items={[
            { key: "sites", label: "Sites", icon: "business-outline", testID: "home-notes-sites", onPress: () => router.push("/sites") },
            ...(me?.role === "admin"
              ? [{ key: "banks", label: "Bank Details", icon: "card-outline" as const, testID: "home-notes-banks", onPress: () => router.push("/bank-accounts") }]
              : []),
          ]}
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
  chip,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  suffix?: string;
  value: string;
  tone: "danger" | "success" | "light";
  testID?: string;
  /** Small tappable tag under the value (e.g. this month's credit notes). */
  chip?: { label: string; onPress: () => void; testID?: string };
}) {
  const valueColor =
    tone === "danger" ? "#FCA5A5" : tone === "success" ? "#86EFAC" : "#FFFFFF";
  const narrow = useWindowDimensions().width < 360;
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
      {/* Own full-width row; the value stays pinned to the bottom. */}
      {chip ? (
        <Pressable testID={chip.testID} onPress={chip.onPress} hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }} style={styles.metricChip} accessibilityLabel="This month's credit notes">
          <Text style={styles.metricChipText} numberOfLines={1}>{chip.label}</Text>
        </Pressable>
      ) : null}
      <Text
        testID={testID}
        style={[
          styles.metricValue,
          { color: valueColor },
          // Web ignores adjustsFontSizeToFit → step the size down for long
          // amounts (e.g. ₹1,31,250.00) so small phones never cut them.
          narrow && value.length >= 12 ? { fontSize: 10 } : narrow && value.length >= 9 ? { fontSize: 12 } : value.length >= 12 ? { fontSize: 12 } : null,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        {value}
      </Text>
    </View>
  );
}

function ActionTile({
  iconSet,
  iconName,
  label,
  onPress,
  iconColor,
  bgColor,
  disabled,
  disabledReason,
  testID,
  badge,
  compact,
  threeCol,
  highlight,
}: {
  /** Primary tile — light yellow accent circle. */
  highlight?: boolean;
  /** 4-per-row tile (admin Quick Create, 2 rows). */
  compact?: boolean;
  /** 3-per-row tile (supervisor Quick Actions). */
  threeCol?: boolean;
  iconSet: "ion" | "mdi";
  iconName: string;
  label: string;
  onPress: () => void;
  /** SOLID accent colour for the icon square (e.g. #EF4444). */
  iconColor: string;
  /** Kept for backward-compat with the pastel variant; not used
   *  by the new white-card + solid-icon-square design. */
  bgColor?: string;
  /** When true, the tile stays visible in the same position but is
   *  greyed out and taps show `disabledReason` via a toast instead
   *  of navigating anywhere. */
  disabled?: boolean;
  disabledReason?: string;
  testID?: string;
  /** Optional red count bubble pinned to the tile's top-right corner
   *  (e.g. "3 new trips awaiting loading" on Trip Overview). */
  badge?: number;
}) {
  const IconCmp: any = iconSet === "ion" ? Ionicons : MaterialCommunityIcons;
  const toast = useToast();
  // Very narrow phones (<= 340px): 12px labels so "Expense" fits.
  const narrow = useWindowDimensions().width <= 340;
  // `bgColor` is intentionally unread — the new tile draws a solid
  // coloured square around a white icon glyph, so the pastel
  // background prop is no longer needed. Kept in the signature so
  // existing call-sites don't have to change.
  void bgColor;
  // Gentle press: the icon circle dips to 92% and springs back.
  const scale = useRef(new Animated.Value(1)).current;
  const springTo = (v: number) =>
    Animated.spring(scale, { toValue: v, friction: 6, tension: 220, useNativeDriver: Platform.OS !== "web" }).start();
  const handlePress = () => {
    if (disabled) {
      toast.show(
        disabledReason ||
          "Not allowed. Ask your admin to enable this permission.",
        "info",
      );
      return;
    }
    if (Platform.OS !== "web") Haptics.selectionAsync().catch(() => {});
    onPress();
  };
  return (
    <Pressable
      testID={testID}
      onPress={handlePress}
      onPressIn={() => !disabled && springTo(0.92)}
      onPressOut={() => springTo(1)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.actionTile,
        compact && styles.actionTileCompact,
        threeCol && styles.actionTileThree,
        pressed && !disabled && !compact ? { opacity: 0.7 } : null,
        disabled ? styles.actionTileDisabled : null,
      ]}
    >
      {({ pressed }) => (
      <>
      <Animated.View
        style={[
          styles.actionIcon,
          compact && styles.actionIconCompact,
          pressed && !disabled ? styles.actionIconPressed : null,
          disabled ? { backgroundColor: colors.surfaceTertiary } : null,
          // Brand accent: the primary tile (New Trip) gets a light
          // Tipper-Yellow circle; navy icon stays for contrast.
          highlight && !disabled && !pressed ? { backgroundColor: colors.accentTint } : null,
          { transform: [{ scale }] },
        ]}
      >
        <IconCmp name={iconName as any} size={compact ? 24 : 22} color={disabled ? colors.muted : iconColor} />
        {compact && badge && badge > 0 ? (
          <View style={styles.tileCount} testID={testID ? `${testID}-badge` : undefined}>
            <Text style={styles.tileCountText}>{badge > 99 ? "99+" : badge}</Text>
          </View>
        ) : null}
      </Animated.View>
      {!compact && badge && badge > 0 ? (
        <View style={styles.tileBadge} testID={testID ? `${testID}-badge` : undefined}>
          <Text style={styles.tileBadgeText}>{badge}</Text>
        </View>
      ) : null}
      <Text
        style={[
          styles.actionLabel,
          compact && styles.actionLabelCompact,
          compact && narrow ? { fontSize: 12 } : null,
          disabled ? styles.actionLabelDisabled : null,
        ]}
        numberOfLines={2}
        minimumFontScale={0.85}
      >
        {label}
      </Text>
      </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // One continuous white surface: header → summary → quick create (Zoho-style).
  root: { flex: 1, backgroundColor: colors.surfaceHome },
  fixedHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  fixedHeaderRounded: {
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    paddingBottom: spacing.lg,
  },
  hero: {
    paddingHorizontal: spacing.lg,
  },
  // Content sheet that rises over the navy hero (rounded top corners).
  heroSheet: {
    marginTop: -16,
    paddingTop: 4,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.surfaceHome,
    zIndex: 1, // glides OVER the parallax money summary
  },
  heroBlock: {
    backgroundColor: colors.brandHero,
    paddingHorizontal: spacing.lg,
    paddingTop: 6,
    paddingBottom: 34,
  },
  // Sits above the GST/BOS strip (34 padding + ~40 strip + gap).
  heroArt: { position: "absolute", right: 0, bottom: 80 },
  heroBounce: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000, backgroundColor: colors.brandHero },
  heroLbl: { color: "rgba(255,255,255,0.72)", fontSize: 13, fontWeight: "600" },
  heroLblRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  heroAccentBar: { width: 3, height: 12, borderRadius: 2, backgroundColor: colors.accent },
  heroAmt: {
    color: colors.onBrand,
    fontFamily: monoFont,
    fontSize: 30,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  splitLine: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.sm,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  splitItem: { flex: 1, flexDirection: "row", alignItems: "center", gap: 5, minHeight: 30 },
  splitDivider: { width: 1, height: 18, marginHorizontal: spacing.md, backgroundColor: "rgba(255,255,255,0.08)" },
  splitDot: { width: 6, height: 6, borderRadius: 3 },
  splitLbl: { color: "rgba(255,255,255,0.68)", fontSize: 12, fontWeight: "600" },
  splitAmt: { flex: 1, color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "700", fontFamily: monoFont },
  cashRow: {
    flexDirection: "row",
    marginTop: 12,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: 16,
    ...softCard
  },
  cashCell: { flex: 1, minHeight: 52, paddingHorizontal: spacing.md, paddingVertical: 8, justifyContent: "center" },
  cashDivider: { width: 1, marginVertical: 12, backgroundColor: colors.divider },
  cashLblRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  cashLbl: { flex: 1, fontSize: 12, fontWeight: "500", color: colors.muted },
  cashAmt: { marginTop: 2, fontSize: 14.5, fontWeight: "600", fontFamily: monoFont },
  statLine: { marginTop: spacing.sm, alignItems: "center" },
  statLineText: { fontSize: 12, color: colors.muted, fontWeight: "500" },
  moreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: 12,
    ...softCard
  },
  moreRowText: { flex: 1, fontSize: 14, fontWeight: "500", color: colors.onSurface },
  moreBadge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.error,
    alignItems: "center",
    justifyContent: "center",
  },
  recvCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.lg,
    ...softCard
  },
  recvTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  recvLabel: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  recvAmount: {
    fontFamily: monoFont,
    fontSize: 28,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 4,
    letterSpacing: -0.5,
  },
  recvBar: {
    flexDirection: "row",
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
    marginTop: spacing.md,
    backgroundColor: colors.surfaceTertiary,
    gap: 2,
  },
  recvBarCurrent: { backgroundColor: colors.success },
  recvBarOverdue: { backgroundColor: colors.error },
  recvLegendRow: { flexDirection: "row", justifyContent: "space-between", marginTop: spacing.sm, gap: spacing.sm },
  recvLegend: { flex: 1, gap: 2 },
  recvLegendHead: { flexDirection: "row", alignItems: "center", gap: 6 },
  recvDot: { width: 8, height: 8, borderRadius: 4 },
  recvLegendLbl: { fontSize: 12, color: colors.muted },
  recvLegendVal: { fontSize: 13, fontWeight: "600", color: colors.onSurface, fontFamily: monoFont },
  statRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  statCell: { flex: 1, alignItems: "center" },
  statSep: { width: 1, height: 28, backgroundColor: colors.divider },
  statLbl: { fontSize: 12, color: colors.muted, fontWeight: "500" },
  statVal: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: 2, fontFamily: monoFont },
  // Lists sit flat inside their section card (the card owns the border).
  listCard: {},
  sectionCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: "hidden",
    ...softCard
  },
  listRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm },
  listDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  dueAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  dueAvatarText: { fontSize: 14, fontWeight: "700", color: colors.brand },
  heroBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  heroLogo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
  },
  logoWrap: {
    position: "relative",
  },
  heroLogoFill: { width: "100%", height: "100%" },
  headerHairline: { position: "absolute", left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  bellIconCenter: { alignItems: "center", justifyContent: "center" },
  logoInitial: { fontSize: 19, fontWeight: "800", fontFamily: "Inter-Bold", color: colors.onBrand },
  logoPlaceholder: {
    backgroundColor: "rgba(255,255,255,0.15)",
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
    color: colors.onBrand,
    fontSize: 17,
    fontWeight: "700",
    fontFamily: "Inter-Bold", // Animated.Text bypasses AppText's font mapping
    letterSpacing: 0.2,
  },
  heroBrandPlaceholder: {
    color: "rgba(255,255,255,0.7)",
    fontStyle: "italic",
    fontWeight: "600",
    fontFamily: "Inter-SemiBold",
  },
  heroSub: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
    marginTop: 2,
  },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
    position: "relative",
  },
  tenantPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    minHeight: 44,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    marginTop: 0,
    marginBottom: spacing.md,
    maxWidth: "100%",
  },
  tenantPillLabel: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  tenantPillValue: {
    color: colors.onBrand,
    fontSize: 13,
    fontWeight: "700",
    flexShrink: 1,
  },
  bellBadgeRow: {
    position: "absolute",
    top: -6,
    right: -6,
    flexDirection: "row",
    gap: 3,
  },
  bellBadge: {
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
  // Amber = customer follow-ups
  bellBadgeFollowUp: {
    backgroundColor: "#D97706",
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
    fontSize: 26,
    fontWeight: "700",
    marginTop: spacing.xs,
  },
  metricChip: { alignSelf: "stretch", minHeight: 22, justifyContent: "center", marginTop: 4, marginBottom: 4, paddingHorizontal: 4, paddingVertical: 3, borderRadius: 999, alignItems: "center", backgroundColor: "rgba(134,239,172,0.18)", borderWidth: 1, borderColor: "rgba(134,239,172,0.45)" },
  metricChipText: { color: "#86EFAC", fontSize: 9.5, fontWeight: "800" },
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
    // Reserve room for exactly two lines of label so every card lines up
    // regardless of whether the label wraps (e.g. "TOTAL DEBIT (-)" wraps
    // while "TOTAL TRIPS" doesn't).
    minHeight: 26,
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: -0.2,
    // Pin the value to the bottom of the card so all three cells share
    // the same baseline.
    marginTop: "auto",
  },
  section: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    // Heading sits tight on its own content (8px); sections are 28px apart.
    marginBottom: spacing.sm,
    minHeight: 32,
  },
  sectionTitleInRow: { marginBottom: 0 },
  sectionGap: { paddingTop: spacing.xl },
  emptyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: 2,
    minHeight: 44,
  },
  emptyRowText: { flex: 1, fontSize: 14, color: colors.onSurfaceSecondary },
  emptyRowLink: { minHeight: 44, justifyContent: "center", alignSelf: "center" },
  sectionTitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: spacing.sm,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  link: {
    color: colors.brand,
    fontSize: 13,
    fontWeight: "600",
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
    gap: 8,
    ...softCard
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
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  supBalBigLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 4,
  },
  supBalBigAmt: {
    fontSize: 20,
    fontWeight: "700",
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
    fontSize: 11,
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
    // Zoho-style: one white card, 4 compact icon+label items per row.
    flexDirection: "row",
    flexWrap: "wrap",
    paddingTop: spacing.xs,
    rowGap: spacing.sm,
  },
  actionTileCompact: { width: "25%", minHeight: 80, paddingHorizontal: 2, paddingVertical: 4, gap: 8 },
  actionIconCompact: { width: 52, height: 52, borderRadius: 26 },
  actionIconPressed: { backgroundColor: colors.brandNavyTintPressed },
  actionLabelCompact: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  // Count pinned to the icon circle (Quick Create) — brand blue, not alarm red.
  tileCount: {
    position: "absolute",
    top: -4,
    right: -8,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.brand,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  tileCountText: { color: colors.onBrand, fontSize: 10, fontWeight: "700", lineHeight: 12 },
  actionTileThree: { width: "33.333%", paddingVertical: 12, paddingHorizontal: 6 },
  supGrid: { paddingVertical: 4, rowGap: 0 },
  invShortcut: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  actionTile: {
    width: "25%",
    paddingVertical: spacing.sm,
    paddingHorizontal: 2,
    alignItems: "center",
    gap: 6,
  },
  tileBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.surface,
  },
  tileBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
    lineHeight: 12,
  },
  actionIcon: {
    // Solid colour square with a white icon glyph inside — replaces
    // the earlier pastel background variant. Compact 46 × 46 so three
    // cards fit comfortably in a row on every Android device.
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandNavyTint,
  },
  actionTileDisabled: {
    opacity: 0.55,
  },
  actionLabelDisabled: {
    color: colors.muted,
  },
  actionIconWrap: {
    display: "none" as any,
  },
  actionIconText: {
    display: "none" as any,
  },
  // Supervisor-only "MY WALLET" card that sits above the supervisor's
  // Quick Actions on the Home tab. Light-blue pastel background with
  // a white circular wallet badge — matches the client's mock.
  walletCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: "#EFF6FF",
    borderColor: "#DBEAFE",
    borderWidth: 1,
    borderRadius: 18,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  walletBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  walletLabel: {
    color: "#2563EB",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  walletValue: {
    color: "#1D4ED8",
    fontSize: 20,
    fontWeight: "700",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  walletHint: {
    color: "#3B82F6",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 2,
  },
  // Legacy supervisor advance card — kept for reference but no longer
  // referenced by the JSX; the new walletCard/walletBadge/... styles
  // above have replaced it.
  supAdvanceCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    ...softCard
  },
  supAdvanceIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: "#14B8A6",
    alignItems: "center",
    justifyContent: "center",
  },
  supAdvanceLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "600",
  },
  supAdvanceValue: {
    color: colors.onSurface,
    fontSize: 20,
    fontWeight: "700",
    marginTop: 2,
  },
  actionLabel: {
    color: colors.onSurface,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
    letterSpacing: 0.1,
    lineHeight: 16,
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
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
    ...softCard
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
    fontSize: 12,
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
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    ...softCard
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
    fontSize: 12,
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
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },

});

// Very light bottom tint per section (≈3–4%), white at the top.
const SECTION_TINTS = {
  blue: "#EEF4FF",
  amber: "#FFF7E6",
  green: "#EDF9F1",
  slate: "#F1F4F9",
} as const;
function SectionTint({ tone }: { tone: keyof typeof SECTION_TINTS }) {
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[colors.surface, SECTION_TINTS[tone]]}
      start={{ x: 0, y: 0.35 }}
      end={{ x: 0, y: 1 }}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}
