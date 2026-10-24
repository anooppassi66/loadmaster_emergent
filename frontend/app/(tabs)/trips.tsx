import { ConfirmPopup } from "../../src/ActionPopup";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  SectionList,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiList } from "../../src/api";
import {
  formatDcNo,
  deleteTrip,
  formatCurrency,
  formatDate,
  getMyAdminScope,
  listCustomers,
  listDrivers,
  listLoadingPoints,
  listMaterials,
  listQuotes,
  listTrips,
  listUsers,
  listVehicles,
  signOut,
  updateTrip,
} from "../../src/store";
import type { Customer, Driver, LoadingPoint, Material, QuoteRecord, Trip, User, Vehicle } from "../../src/types";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { PickerModal } from "../../src/Picker";
import { DateField } from "../../src/DateField";
import { BillPhotoPreview, openTripPhotos, type PreviewPhoto } from "../../src/BillPhotoPreview";
import { tripRouteKm } from "../../src/TripDistanceRow";
import { useAuth } from "../../src/auth";
import Ionicons from "@react-native-vector-icons/ionicons";
import { fullResync, usePoll, useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";
import { useToast } from "../../src/Toast";
import { cancelDelete, isPendingDelete, scheduleDelete, UNDO_MS } from "../../src/undoDelete";

/** The trip's LOCAL calendar date as YYYY-MM-DD — the same day the card
 *  renders via formatDate(). Never slice the raw ISO string: trips saved
 *  at IST midnight are stored as the previous UTC day (…T18:30:00Z), so a
 *  raw slice puts them under the wrong day/month group. */
function tripDayKey(iso: string): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso; // date-only, no shift
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Font size that keeps a summary value on one line in its narrow column
// (adjustsFontSizeToFit is native-only, so size by text length).
const fitSize = (text: string, base: number) => {
  const n = text.length;
  if (n <= 10) return base;
  if (n <= 12) return base - 2;
  if (n <= 14) return base - 4;
  return base - 6;
};


const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export default function TripsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me, refresh: refreshAuth } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const toast = useToast();

  // 5-second delta sync: draft trips must sync near-instantly between
  // Admin and Supervisor devices — backend is the single source of truth.
  //
  // IMPORTANT: `stats.isInitial === true` on the very first pull after
  // login / fresh install / fullResync(). The rows returned by that
  // pull are the account's *baseline* (they existed before this
  // device/account started tracking), so we MUST NOT toast
  // "N new trips synced" for them — otherwise a brand-new Admin who
  // logs in for the first time sees "16 new trips synced" for the
  // pre-existing tenant data, which reads like 16 new events just
  // happened. Only genuine cross-device deltas (isInitial=false)
  // deserve the toast.
  usePoll(5000, (stats) => {
    if (stats.totals.trips > 0 || stats.totals.customers > 0) {
      load();
      if (
        stats.totals.trips > 0 &&
        !isSupervisor &&
        !stats.isInitial
      ) {
        toast.show(`📥 ${stats.totals.trips} new trip${stats.totals.trips > 1 ? "s" : ""} synced`);
      }
    }
  });
  const [trips, setTrips] = useState<Trip[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loadingPoints, setLoadingPoints] = useState<LoadingPoint[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [invoices, setInvoices] = useState<QuoteRecord[]>([]);
  const [query, setQuery] = useState("");
  // ── Filter By ──────────────────────────────────────────────────────
  // Each dimension is single-select; `null` means "all". Filters apply
  // ON TOP of the search query and the supervisor draft/approved toggle.
  const [filterCustomerId, setFilterCustomerId] = useState<string | null>(null);
  const [filterMaterialId, setFilterMaterialId] = useState<string | null>(null);
  const [filterVehicleId, setFilterVehicleId] = useState<string | null>(null);
  const [filterDriverId, setFilterDriverId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | "draft" | "published">("all");
  const [filterMonth, setFilterMonth] = useState<string | null>(null); // "YYYY-MM"
  // Custom date range (DD-MM-YYYY strings, DateField format). When set,
  // this overrides the Month filter — the two are mutually exclusive in
  // the UI to avoid confusing double windows.
  const [filterFrom, setFilterFrom] = useState<string>("");
  const [filterTo, setFilterTo] = useState<string>("");
  const [dateRangeOpen, setDateRangeOpen] = useState(false);
  const [dateRangeDraft, setDateRangeDraft] = useState({ from: "", to: "" });
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterPicker, setFilterPicker] = useState<
    "customer" | "material" | "vehicle" | "driver" | "month" | null
  >(null);
  // Supervisor-only view mode: toggle between their pending drafts and
  // their recently approved trip history.
  // All Trips tabs — every trip appears in exactly ONE tab: Draft
  // (sale details pending) / Non-GST / GST (published, split by bill
  // type). Derived from live trip data, so a trip moves to the correct
  // tab automatically the moment its status or bill type changes.
  const [tripTab, setTripTab] = useState<"draft" | "non_gst" | "gst">(
    "draft",
  );
  const [rowSheet, setRowSheet] = useState<{ open: boolean; trip?: Trip }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; trip?: Trip }>({ open: false });
  const [photoView, setPhotoView] = useState<{ photos: PreviewPhoto[]; index: number } | null>(null);
  // Trip Route details popup — opened from the 📏 km chip on a card;
  // read-only Loading Point + Site Location details.
  const [routeInfo, setRouteInfo] = useState<Trip | null>(null);
  // (Removed) Supervisor's "My Wallet" snapshot state — the card was
  // removed from the Trips screen on Sep 2026. The same wallet, with a
  // richer pastel design, now lives on the supervisor Home tab.

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    // SERVER-FIRST: fetch trips directly from the backend so every
    // device logged into the same admin displays the EXACT same list.
    // Local cache is only a fallback for offline. This eliminates every
    // divergence caused by stale AsyncStorage on a given device.
    let serverTrips: Trip[] | null = null;
    try {
      const raw = await apiList<Trip>("trips");
      // Scope-filter client side using the same rule as getMyAdminScope():
      //   super_admin → sees everything
      //   admin      → sees trips whose adminId matches their own user id
      //   supervisor → sees trips whose adminId matches their creator (admin)
      const scope = await getMyAdminScope();
      serverTrips = scope === null
        ? raw
        : raw.filter((t) => (t as any).adminId === scope);
    } catch {
      serverTrips = null; // fall through to local cache
    }
    const [c, m, v, dr, us, qs, lp] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listUsers(),
      listQuotes(),
      listLoadingPoints(),
    ]);
    const t = serverTrips ?? (await listTrips());
    // Primary sort: newest-created first. If both share a createdAt (or one
    // is missing), fall back to the trip's business date. Guarantees a fresh
    // save lands at the top of the Trips tab regardless of trip date.
    setTrips(
      t.filter((x) => !isPendingDelete(x.id)).sort((a, b) => {
        const ca = a.createdAt || "";
        const cb = b.createdAt || "";
        if (ca && cb && ca !== cb) return ca < cb ? 1 : -1;
        return a.date < b.date ? 1 : -1;
      }),
    );
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
    setLoadingPoints(lp);
    setUsers(us);
    setInvoices(qs);
    // Supervisor wallet snapshot no longer fetched here — the Home tab
    // renders its own richer wallet card and calls `getSupervisorBalance`
    // there.
    setFirstLoadDone(true);
  }, []);

  /** invoiceId → invoice number, so a billed Load Card can show
   *  "Invoice No: INV-…" prominently. */
  const invoiceNumberById = useMemo(
    () =>
      Object.fromEntries(invoices.map((q) => [q.id, q.number])) as Record<
        string,
        string
      >,
    [invoices],
  );

  useFocusEffect(
    useCallback(() => {
      // On every entry into the Trips screen force a FULL resync
      // (ignore last-sync timestamp) so this device pulls every trip
      // for the current admin scope from the backend. This is the
      // guarantee that all devices logged into the same account show
      // identical Trips + Drafts, regardless of how stale their local
      // last-sync timestamp is. Local storage is only an offline cache.
      (async () => {
        try {
          await fullResync();
        } catch {
          /* offline — fall back to local cache */
        }
        await load();
      })();
    }, [load]),
  );
  // Live multi-device sync: when any device approves/rejects/edits a
  // trip, our poll fires the bus and every mounted trips screen
  // refetches automatically.
  useSyncedLoader(load);

  // For supervisors: track their own pending drafts to detect when one
  // flips to published (drives the celebratory toast). We track
  // previously-seen draft IDs in a ref so we only fire the toast once
  // per approval.
  const seenDraftIdsRef = useRef<Set<string> | null>(null);
  const myPendingDrafts = useMemo(
    () =>
      isSupervisor
        ? trips.filter(
            (t) => t.status === "draft" && t.createdByUserId === me?.id,
          )
        : [],
    [trips, isSupervisor, me?.id],
  );

  useEffect(() => {
    if (!isSupervisor || !me?.id) return;
    const prevDraftIds = seenDraftIdsRef.current;
    const currentDraftIds = new Set(myPendingDrafts.map((t) => t.id));
    // Skip the first render so we don't toast for pre-existing drafts.
    if (prevDraftIds) {
      for (const id of prevDraftIds) {
        if (currentDraftIds.has(id)) continue;
        // This trip was a draft on the previous poll but isn't in the
        // current draft list — either approved (status !== draft) or deleted.
        const stillThere = trips.find((t) => t.id === id);
        if (stillThere && stillThere.status !== "draft") {
          const dc = stillThere.dcNo || "your trip";
          toast.show(`🎉 Your DC ${formatDcNo(dc)} was approved`);
        }
      }
    }
    seenDraftIdsRef.current = currentDraftIds;
  }, [myPendingDrafts, trips, isSupervisor, me?.id, toast]);

  // Tab pill counts — computed on the scoped base (BEFORE the active
  // tab's filter) so each pill always shows its real number.
  const tabCounts = useMemo(() => {
    const base = trips.filter(
      (t) =>
        !t.deleted &&
        t.status !== "new" &&
        t.status !== "loading" &&
        t.status !== "cancelled",
    );
    const scoped = isSupervisor
      ? base.filter((t) => t.createdByUserId === me?.id)
      : base;
    const drafts = scoped.filter((t) => t.status === "draft").length;
    const gst = scoped.filter(
      (t) => t.status !== "draft" && t.billType === "gst",
    ).length;
    return {
      draft: drafts,
      gst,
      non_gst: scoped.length - drafts - gst,
    };
  }, [trips, isSupervisor, me?.id]);

  // Trips of the active tab only (scope + tab, no filters / search) —
  // the base for both the list and the Loads summary "of Y" total.
  const tabScoped = useMemo(() => {
    // "All Trips" is the operational ledger — only trips that have
    // actually been loaded (status: draft) or completed (published)
    // should appear here. Trips still in the pre-loading stages
    // (`new`, `loading`) live under Trip Overview until the driver
    // logs the load, and cancelled trips stay in Trip Overview too.
    const opTrips = trips.filter(
      (t) =>
        t.status !== "new" &&
        t.status !== "loading" &&
        t.status !== "cancelled",
    );
    // Scope first: supervisors only ever see their own work.
    const scoped: Trip[] = isSupervisor
      ? opTrips.filter((t) => t.createdByUserId === me?.id)
      : opTrips;
    // Then the tab — Draft / Non-GST / GST are mutually exclusive
    // buckets, so a trip appears in exactly one tab and moves
    // automatically when its status or bill type changes.
    if (tripTab === "draft") return scoped.filter((t) => t.status === "draft");
    if (tripTab === "gst") {
      return scoped.filter((t) => t.status !== "draft" && t.billType === "gst");
    }
    // Non-GST: published trips never marked GST (legacy trips with
    // no billType land here too).
    return scoped.filter((t) => t.status !== "draft" && t.billType !== "gst");
  }, [trips, isSupervisor, me?.id, tripTab]);

  const filtered = useMemo(() => {
    let scoped: Trip[] = tabScoped;
    // Apply structured "Filter by" selections BEFORE search — search
    // then further narrows results. Each dimension is independent.
    if (filterCustomerId) {
      scoped = scoped.filter((t) => t.customerId === filterCustomerId);
    }
    if (filterMaterialId) {
      scoped = scoped.filter((t) => t.materialId === filterMaterialId);
    }
    if (filterVehicleId) {
      scoped = scoped.filter((t) => t.vehicleId === filterVehicleId);
    }
    if (filterDriverId) {
      scoped = scoped.filter((t) => t.driverId === filterDriverId);
    }
    if (filterStatus !== "all") {
      scoped = scoped.filter((t) =>
        filterStatus === "draft"
          ? t.status === "draft"
          : t.status === "published" || !t.status,
      );
    }
    if (filterMonth) {
      scoped = scoped.filter(
        (t) => tripDayKey(t.date).slice(0, 7) === filterMonth,
      );
    }
    // Custom date range — inclusive on both ends. Trip dates are ISO so
    // we compare millisecond timestamps at day granularity.
    if (filterFrom || filterTo) {
      const toMs = (dmy: string, endOfDay: boolean) => {
        const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        if (!m) return null;
        return new Date(
          parseInt(m[3], 10),
          parseInt(m[2], 10) - 1,
          parseInt(m[1], 10),
          endOfDay ? 23 : 0,
          endOfDay ? 59 : 0,
          endOfDay ? 59 : 0,
          endOfDay ? 999 : 0,
        ).getTime();
      };
      const fromMs = filterFrom ? toMs(filterFrom, false) : null;
      const toMsV = filterTo ? toMs(filterTo, true) : null;
      scoped = scoped.filter((t) => {
        const ts = new Date(t.date).getTime();
        if (isNaN(ts)) return false;
        if (fromMs != null && ts < fromMs) return false;
        if (toMsV != null && ts > toMsV) return false;
        return true;
      });
    }
    const q = query.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((t) => {
      const cust = customers.find((c) => c.id === t.customerId);
      const mat = materials.find((m) => m.id === t.materialId);
      const veh = vehicles.find((v) => v.id === t.vehicleId);
      const drv = drivers.find((d) => d.id === t.driverId);
      // Month/year matching helpers based on trip.date (YYYY-MM-DD)
      const dateStr = t.date || "";
      const yr = dateStr.slice(0, 4);
      const moNum = dateStr.slice(5, 7); // "09"
      const moIdx = Number(moNum) - 1;
      const monthFull =
        moIdx >= 0 && moIdx < 12 ? MONTHS[moIdx].toLowerCase() : "";
      const monthShort = monthFull ? monthFull.slice(0, 3) : "";
      const monthYearFull = monthFull ? `${monthFull} ${yr}` : "";
      const monthYearShort = monthShort ? `${monthShort} ${yr}` : "";
      const numericMy = moNum && yr ? `${moNum}-${yr}` : "";
      const numericMySlash = moNum && yr ? `${moNum}/${yr}` : "";
      return (
        (cust?.name || "").toLowerCase().includes(q) ||
        (mat?.name || "").toLowerCase().includes(q) ||
        (veh?.number || "").toLowerCase().includes(q) ||
        (drv?.name || "").toLowerCase().includes(q) ||
        t.dcNo.toLowerCase().includes(q) ||
        formatDate(t.date).toLowerCase().includes(q) ||
        monthFull.includes(q) ||
        monthShort.includes(q) ||
        monthYearFull.includes(q) ||
        monthYearShort.includes(q) ||
        numericMy.includes(q) ||
        numericMySlash.includes(q) ||
        yr.includes(q)
      );
    });
  }, [
    query,
    tabScoped,
    customers,
    materials,
    vehicles,
    drivers,
    filterCustomerId,
    filterMaterialId,
    filterVehicleId,
    filterDriverId,
    filterStatus,
    filterMonth,
    filterFrom,
    filterTo,
  ]);

  // Distinct months (YYYY-MM) present in the loaded trip set — used to
  // build the "Month" picker without hard-coding a year range.
  const monthOptions = useMemo(() => {
    const s = new Set<string>();
    for (const t of trips) {
      const k = tripDayKey(t.date).slice(0, 7);
      if (k) s.add(k);
    }
    return Array.from(s)
      .sort((a, b) => (a < b ? 1 : -1))
      .map((k) => {
        const [y, m] = k.split("-");
        const idx = Number(m) - 1;
        const name = idx >= 0 && idx < 12 ? MONTHS[idx] : m;
        return { id: k, label: `${name} ${y}` };
      });
  }, [trips]);

  // Count of active filter dimensions (excluding search + supervisor toggle).
  const activeFilterCount =
    (filterCustomerId ? 1 : 0) +
    (filterMaterialId ? 1 : 0) +
    (filterVehicleId ? 1 : 0) +
    (filterDriverId ? 1 : 0) +
    (filterStatus !== "all" ? 1 : 0) +
    (filterMonth ? 1 : 0) +
    (filterFrom || filterTo ? 1 : 0);

  // Loads summary (above the date groups). Period = date filter if set,
  // else the current month. Count follows the active tab; when search or
  // other filters narrow the list it reads "X of Y" so it always matches
  // the cards on screen.
  const loadsSummary = useMemo(() => {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const hasDateFilter = !!(filterMonth || filterFrom || filterTo);
    const inPeriod = (t: Trip) =>
      hasDateFilter || tripDayKey(t.date).slice(0, 7) === curMonth;
    const monthLabel = (ym: string) =>
      `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
    const periodLabel =
      filterFrom || filterTo
        ? `${(filterFrom || "…").replace(/-/g, "/")} – ${(filterTo || "…").replace(/-/g, "/")}`
        : filterMonth
          ? monthLabel(filterMonth)
          : monthLabel(curMonth);
    const shown = filtered.filter(inPeriod);
    const dmyMs = (dmy: string, end: boolean) => {
      const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (!m) return null;
      return new Date(+m[3], +m[2] - 1, +m[1], end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0).getTime();
    };
    const fromMs = filterFrom ? dmyMs(filterFrom, false) : null;
    const toMs = filterTo ? dmyMs(filterTo, true) : null;
    // Same date predicate the list uses, so "of Y" counts the same period.
    const datePred = (t: Trip) => {
      if (filterMonth && tripDayKey(t.date).slice(0, 7) !== filterMonth) return false;
      if (fromMs != null || toMs != null) {
        const ts = new Date(t.date).getTime();
        if (isNaN(ts)) return false;
        if (fromMs != null && ts < fromMs) return false;
        if (toMs != null && ts > toMs) return false;
      }
      return true;
    };
    const base = tabScoped.filter(hasDateFilter ? datePred : inPeriod);
    const narrowed =
      !!query.trim() ||
      !!filterCustomerId ||
      !!filterMaterialId ||
      !!filterVehicleId ||
      !!filterDriverId ||
      filterStatus !== "all";
    const byPurchase = (t: Trip) => isSupervisor || t.status === "draft";
    const qty = shown.reduce(
      (s, t) => s + (byPurchase(t) ? t.purchaseQuantity || 0 : t.quantity || 0),
      0,
    );
    const amount = shown.reduce(
      (s, t) =>
        s +
        (byPurchase(t)
          ? (t.purchaseQuantity || 0) * (t.purchaseRate || 0)
          : t.amount || 0),
      0,
    );
    return { periodLabel, count: shown.length, total: base.length, narrowed, qty, amount };
  }, [
    filtered,
    tabScoped,
    query,
    filterCustomerId,
    filterMaterialId,
    filterVehicleId,
    filterDriverId,
    filterStatus,
    filterMonth,
    filterFrom,
    filterTo,
    isSupervisor,
  ]);

  const resetFilters = useCallback(() => {
    setFilterCustomerId(null);
    setFilterMaterialId(null);
    setFilterVehicleId(null);
    setFilterDriverId(null);
    setFilterStatus("all");
    setFilterMonth(null);
    setFilterFrom("");
    setFilterTo("");
  }, []);

  const sections = useMemo(() => {
    // Group by trip DATE (local calendar day), newest day first. Within a
    // day, trips keep the incoming order (newest-created first from the
    // store). Section header shows "Sun, 05/10/2026" plus the day
    // total — makes daily reconciliation much easier than month groups.
    //
    // IMPORTANT: the key comes from tripDayKey — the trip's LOCAL date,
    // the same one the card renders via formatDate(). Slicing the raw ISO
    // string would take the UTC date, and trips saved at IST midnight are
    // stored as the previous UTC day (…T18:30:00Z) — that put cards under
    // the wrong day header.
    const byDay = new Map<string, Trip[]>();
    for (const t of filtered) {
      const key = tripDayKey(t.date);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push(t);
    }
    const keys = Array.from(byDay.keys()).sort((a, b) => (a < b ? 1 : -1));
    const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return keys.map((k) => {
      const items = byDay.get(k)!;
      // Supervisors always see the purchase-side total in their daily
      // header — matches the card body which hides sale details from them.
      // Drafts count at their PURCHASE amount (qty × purchase rate) — the
      // real money on the load — instead of being forced to ₹0.00.
      const total = isSupervisor
        ? items.reduce(
            (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
            0,
          )
        : items.reduce(
            (s, t) =>
              s +
              (t.status === "draft"
                ? (t.purchaseQuantity || 0) * (t.purchaseRate || 0)
                : t.amount),
            0,
          );
      const draftCount = items.filter((t) => t.status === "draft").length;
      const d = new Date(`${k}T00:00:00`);
      const label =
        k && !isNaN(d.getTime())
          ? `${DAYS[d.getDay()]}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`
          : "Unscheduled";
      return { key: k, title: label, total, data: items, draftCount };
    });
  }, [filtered, isSupervisor]);

  const buildRowActions = () => {
    const trip = rowSheet.trip;
    if (!trip) return [];
    const isDraft = trip.status === "draft";
    const isOwnDraft = isDraft && trip.createdByUserId === me?.id;
    const actions: any[] = [];

    if (!isDraft) {
      actions.push({
        key: "open",
        label: "Open Customer Ledger",
        icon: "▤",
        tone: "brand",
        testID: "trip-open-ledger",
        onPress: () => router.push(`/customer/${trip.customerId}`),
      });
    }

    if (isDraft && !isSupervisor) {
      // Admin/Super: Approve & Publish
      actions.push({
        key: "approve",
        label: "Approve & Publish",
        icon: "✓",
        tone: "brand",
        testID: "trip-approve",
        onPress: async () => {
          // One-tap publish only when the draft already carries Sale
          // Qty + Rate. Supervisor drafts are saved with sale side = 0,
          // so those route to the Approve form where the admin enters
          // the rate — publishing them directly would write a ₹0 trip
          // into the customer ledger.
          const saleQty = Number(trip.quantity || 0);
          const saleRate = Number(trip.rate || 0);
          if (!(saleQty > 0 && saleRate > 0)) {
            toast.show("Enter Sale Qty & Rate to approve this draft");
            router.push(`/add-trip?editId=${trip.id}`);
            return;
          }
          try {
            const cust = customers.find((c) => c.id === trip.customerId);
            await updateTrip(trip.id, {
              status: "published",
              amount: saleQty * saleRate,
              billType:
                trip.billType ||
                (cust?.customerType === "gst" ? "gst" : "non_gst"),
              approvedByUserId: me?.id || null,
              approvedAt: new Date().toISOString(),
            });
            toast.success("Trip approved & published ✅");
            load();
          } catch (err: any) {
            toast.error(err?.message || "Could not publish the draft");
          }
        },
      });
    }

    // Edit rules:
    // - Admin/Super: any trip
    // - Supervisor: only their own draft
    if (!isSupervisor || isOwnDraft) {
      actions.push({
        key: "edit",
        label: isDraft ? "Edit Draft" : "Edit Trip",
        icon: "✎",
        tone: "brand",
        testID: "trip-edit",
        onPress: () => router.push(`/add-trip?editId=${trip.id}`),
      });
    }

    // Delete rules:
    // - Admin/Super: any trip
    // - Supervisor: any draft (own OR another supervisor's) so they can
    //   clean up before an Admin approves it. Deletion propagates to Admin
    //   & Super Admin devices through the sync layer.
    if (!isSupervisor || isDraft) {
      actions.push({
        key: "delete",
        label: isDraft ? "Delete Draft" : "Delete Trip",
        icon: "🗑",
        tone: "danger",
        testID: "trip-delete",
        onPress: () => setConfirmDel({ open: true, trip }),
      });
    }

    if (actions.length === 0) {
      // Supervisor viewing a draft that isn't theirs (very rare)
      actions.push({
        key: "readonly",
        label: "Pending Admin approval",
        icon: "⏳",
        tone: "brand",
        testID: "trip-readonly",
        onPress: () => {},
      });
    }
    return actions;
  };

  return (
    <View style={styles.root}>
      {/* Navy header — same brand background as the Profit & Loss page
          header (client request, Oct 2026). Title / buttons switch to
          white-on-navy so they stay clearly visible. */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {me && isSupervisor ? (
            <>
              <Text style={styles.greetText} numberOfLines={1} adjustsFontSizeToFit>
                Hi 👋 {me.name.split(" ")[0]}
              </Text>
              <Text style={styles.greetSub} numberOfLines={1}>
                {tripTab === "draft"
                  ? "Your draft trips awaiting approval"
                  : tripTab === "gst"
                    ? "Your GST-billed trips"
                    : "Your Non-GST trips"}
              </Text>
            </>
          ) : (
            <Text style={styles.title} numberOfLines={1}>
              All Trips
            </Text>
          )}
        </View>
        <View style={styles.headerActions}>
          {/* Notification bell + count badge removed from this header —
              unread alerts now badge the Trips tab in the bottom
              navigation instead. */}
          {/* Expense + Attendance shortcuts removed per user request
              (Sep 2026). Both are still reachable from the supervisor
              Home Quick Actions grid — the top-bar is intentionally
              lean now. */}
          <Pressable
            testID="trips-add-btn"
            onPress={() => router.push("/add-trip")}
            style={styles.addBtn}
          >
            <Text style={styles.addBtnText}>+ Add New</Text>
          </Pressable>
          <Pressable
            testID="trips-logout-btn"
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
      {/* All Trips tabs — every trip lives in exactly ONE tab and
          moves automatically when its status/bill type changes.
          Pills show real counts from the scoped base (tabCounts). */}
      <View style={styles.segmentWrap}>
        {(
          [
            { key: "draft", label: "Draft", icon: "create-outline" },
            { key: "non_gst", label: "Non-GST", icon: "receipt-outline" },
            { key: "gst", label: "GST", icon: "shield-checkmark-outline" },
          ] as const
        ).map((tab) => {
          const n = tabCounts[tab.key];
          const active = tripTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              testID={`trips-tab-${tab.key}`}
              onPress={() => setTripTab(tab.key)}
              style={({ pressed }) => [
                styles.segmentBtn,
                active && styles.segmentBtnActive,
                pressed && { opacity: 0.75 },
              ]}
            >
              <Ionicons
                name={tab.icon}
                size={15}
                color={active ? colors.onBrandPrimary : colors.muted}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.segmentText,
                  active && styles.segmentTextActive,
                ]}
              >
                {tab.label}
              </Text>
              {n > 0 ? (
                <View
                  style={[
                    styles.segmentPill,
                    active && styles.segmentPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentPillText,
                      active && styles.segmentPillTextActive,
                    ]}
                  >
                    {n}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <View style={styles.searchWrap}>
        <View style={styles.searchRow}>
          <TextInput
            testID="trips-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search customer / DC / vehicle"
            placeholderTextColor={colors.muted}
            // Single line — on narrow phones the long placeholder used
            // to wrap and its clipped second line showed up as faint
            // "…" dots under the search box (client report, Oct 2026).
            numberOfLines={1}
            // Cap system font scaling so an enlarged phone font can't
            // stretch the row past its parent (same rule as trip chips).
            maxFontSizeMultiplier={1.2}
            style={styles.search}
          />
          <Pressable
            testID="trips-filter-btn"
            onPress={() => setFilterOpen(true)}
            hitSlop={6}
            style={({ pressed }) => [
              styles.filterBtn,
              activeFilterCount > 0 && styles.filterBtnActive,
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
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
        {activeFilterCount > 0 ? (
          <View style={styles.filterChipsRow}>
            {filterCustomerId ? (
              <FilterChip
                label={`Customer: ${customers.find((c) => c.id === filterCustomerId)?.name || "—"}`}
                onClear={() => setFilterCustomerId(null)}
                testID="chip-customer"
              />
            ) : null}
            {filterMaterialId ? (
              <FilterChip
                label={`Material: ${materials.find((m) => m.id === filterMaterialId)?.name || "—"}`}
                onClear={() => setFilterMaterialId(null)}
                testID="chip-material"
              />
            ) : null}
            {filterVehicleId ? (
              <FilterChip
                label={`Vehicle: ${vehicles.find((v) => v.id === filterVehicleId)?.number || "—"}`}
                onClear={() => setFilterVehicleId(null)}
                testID="chip-vehicle"
              />
            ) : null}
            {filterDriverId ? (
              <FilterChip
                label={`Driver: ${drivers.find((d) => d.id === filterDriverId)?.name || "—"}`}
                onClear={() => setFilterDriverId(null)}
                testID="chip-driver"
              />
            ) : null}
            {filterStatus !== "all" ? (
              <FilterChip
                label={`Status: ${filterStatus === "draft" ? "Draft" : "Published"}`}
                onClear={() => setFilterStatus("all")}
                testID="chip-status"
              />
            ) : null}
            {filterMonth ? (
              <FilterChip
                label={`Month: ${monthOptions.find((m) => m.id === filterMonth)?.label || filterMonth}`}
                onClear={() => setFilterMonth(null)}
                testID="chip-month"
              />
            ) : null}
            {filterFrom || filterTo ? (
              <FilterChip
                label={`Dates: ${filterFrom || "…"} → ${filterTo || "…"}`}
                onClear={() => {
                  setFilterFrom("");
                  setFilterTo("");
                }}
                testID="chip-range"
              />
            ) : null}
            <Pressable
              testID="chip-reset-all"
              onPress={resetFilters}
              style={({ pressed }) => [
                styles.resetAllBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.resetAllText}>Reset all</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* "My Wallet" card removed from Trips (Sep 2026). The full
          wallet with the same styling now lives on the supervisor
          Home tab; the Trips list stays focused on drafts/approved
          trips only. */}

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          firstLoadDone ? (
            <View style={styles.loadsCard} testID="trips-loads-summary">
              <Text style={styles.loadsPeriod} numberOfLines={1}>
                {loadsSummary.periodLabel.toUpperCase()}
              </Text>
              <View style={styles.loadsRow}>
                <View style={styles.loadsCell}>
                  <Text style={styles.loadsLabel}>LOADS</Text>
                  <Text style={styles.loadsValue} testID="trips-loads-count">
                    {loadsSummary.count}
                    {loadsSummary.narrowed ? (
                      <Text style={styles.loadsOf}> of {loadsSummary.total}</Text>
                    ) : null}
                  </Text>
                </View>
                <View style={styles.loadsDivider} />
                <View style={styles.loadsCell}>
                  <Text style={styles.loadsLabel}>QUANTITY</Text>
                  <Text
                    style={[
                      styles.loadsValue,
                      { fontSize: fitSize(Number(loadsSummary.qty.toFixed(2)).toLocaleString("en-IN"), 17) },
                    ]}
                    numberOfLines={1}
                  >
                    {Number(loadsSummary.qty.toFixed(2)).toLocaleString("en-IN")}
                  </Text>
                </View>
                <View style={styles.loadsDivider} />
                <View style={[styles.loadsCell, { flex: 1.4 }]}>
                  <Text style={styles.loadsLabel}>AMOUNT</Text>
                  <Text
                    style={[
                      styles.loadsValue,
                      { color: colors.brandPrimary, fontSize: fitSize(formatCurrency(loadsSummary.amount), 17) },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {formatCurrency(loadsSummary.amount)}
                  </Text>
                </View>
              </View>
            </View>
          ) : null
        }
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing.xl,
        }}
        ListEmptyComponent={
          // Skeleton until the first fetch answers — the "No trips yet"
          // copy renders only once the list is confirmed empty.
          !firstLoadDone ? (
            <ListSkeleton rows={4} />
          ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {tripTab === "draft"
                ? "No draft trips"
                : tripTab === "gst"
                  ? "No GST trips yet"
                  : "No Non-GST trips yet"}
            </Text>
            <Text style={styles.emptyText}>
              {tripTab === "draft"
                ? isSupervisor
                  ? "Add a new draft trip — it will appear here until your admin approves it."
                  : "Trips saved as drafts will show up here for approval."
                : "Trips appear here once their sale details are saved with this bill type."}
            </Text>
            {!isSupervisor || tripTab === "draft" ? (
              <Pressable
                testID="trips-empty-add"
                onPress={() => router.push("/add-trip")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>
                  {isSupervisor ? "+ Add Draft Trip" : "+ Add First Trip"}
                </Text>
              </Pressable>
            ) : null}
          </View>
          )
        }
        renderSectionHeader={({ section }) => {
          const s = section as any;
          const loads = s.data?.length || 0;
          const drafts = s.draftCount || 0;
          const published = loads - drafts;
          const supApproved = isSupervisor && tripTab !== "draft";
          return (
            <View style={styles.sectionHeader} testID={`trips-section-${s.key}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>{s.title}</Text>
                <Text style={styles.sectionSub}>
                  {isSupervisor
                    ? tripTab === "draft"
                      ? `${drafts} ${drafts === 1 ? "draft" : "drafts"} pending approval`
                      : `${published} approved ${published === 1 ? "trip" : "trips"}`
                    : `${published} ${published === 1 ? "load" : "loads"}${drafts > 0 ? `  ${drafts} pending` : ""}`}
                </Text>
              </View>
              {!isSupervisor || supApproved ? (
                <Text style={styles.sectionTotal}>
                  {formatCurrency(s.total)}
                </Text>
              ) : null}
            </View>
          );
        }}
        renderItem={({ item }) => {
          const cust = customers.find((c) => c.id === item.customerId);
          const mat = materials.find((m) => m.id === item.materialId);
          const veh = vehicles.find((v) => v.id === item.vehicleId);
          const drv = drivers.find((d) => d.id === item.driverId);
          const isDraft = item.status === "draft";
          // Supervisors only entered PURCHASE data; the sale side is
          // added by the Admin during approval. To keep supervisors
          // focused on what they logged (and to avoid exposing the
          // customer-facing sale price), we always show purchase data
          // for them — even after the trip has been published.
          const showPurchaseSide =
            isDraft ||
            (isSupervisor &&
              (item.purchaseQuantity != null || item.purchaseRate != null));
          const displayQty = showPurchaseSide
            ? (item.purchaseQuantity != null
                ? item.purchaseQuantity
                : item.quantity)
            : item.quantity;
          const displayRate = showPurchaseSide
            ? (item.purchaseRate != null ? item.purchaseRate : item.rate)
            : item.rate;
          const displayAmount = showPurchaseSide
            ? (item.purchaseQuantity || 0) * (item.purchaseRate || 0)
            : item.amount;
          return (
            <Pressable
              testID={`trip-row-${item.id}`}
              onPress={() => setRowSheet({ open: true, trip: item })}
              style={({ pressed }) => [
                styles.card,
                isDraft && styles.cardDraft,
                pressed && { opacity: 0.85 },
              ]}
            >
              {isDraft ? (
                <View style={styles.draftPillRow}>
                  <View
                    style={[
                      styles.draftPill,
                      { backgroundColor: "#FEF3C7", borderColor: "#FDE68A" },
                    ]}
                  >
                    <Text style={[styles.draftPillText, { color: "#92400E" }]}>
                      {isSupervisor
                        ? "⏳ PENDING APPROVAL"
                        : "⏳ DRAFT — needs sale details"}
                    </Text>
                  </View>
                </View>
              ) : null}
              <View style={styles.rowTop}>
                <Text style={styles.custName}>
                  {cust?.name || item.customerName || "Unknown"}
                </Text>
                <Text
                  style={[
                    styles.amount,
                    isDraft && { color: "#92400E" },
                  ]}
                >
                  {/* Drafts show the PURCHASE amount (qty × purchase rate)
                      — the real money on the load — per user request. */}
                  {formatCurrency(displayAmount)}
                </Text>
              </View>
              <View style={styles.rowMid}>
                <Text style={styles.meta}>{formatDate(item.date)}</Text>
                {item.dcNo ? (
                  <Text style={styles.metaPill}>DC {formatDcNo(item.dcNo)}</Text>
                ) : null}
                {/* Billed on a GST invoice? Small pill right next to the DC
                    number, same style: "DC 3  INV 008". */}
                {(() => {
                  const raw =
                    item.invoicedInInvoiceNumber ||
                    (item.invoicedInInvoiceId
                      ? invoiceNumberById[item.invoicedInInvoiceId]
                      : "") ||
                    "";
                  if (!raw) return null;
                  const digits = raw.replace(/\D/g, "");
                  const short = digits
                    ? String(parseInt(digits, 10)).padStart(3, "0")
                    : raw;
                  return (
                    <Text
                      style={styles.metaPill}
                      testID={`trip-invoice-no-${item.id}`}
                    >
                      INV {short}
                    </Text>
                  );
                })()}
                {isDraft ? (
                  <Text style={[styles.metaPill, styles.metaPillMuted]}>
                    Purchase
                  </Text>
                ) : null}
              </View>
              {item.siteLandmark ? (
                <View style={styles.siteRow}>
                  <Text style={styles.siteIcon}>📍</Text>
                  <Text style={styles.siteText} numberOfLines={1}>
                    {item.siteLandmark}
                  </Text>
                </View>
              ) : null}
              {/* The full delivery address is intentionally NOT shown on
                  the card — it lives in the Trip Route popup (tap the
                  📏 km chip) so the card stays clean. */}
              {/* Compact 2-line detail block. Line 1: material / qty /
                  rate / km. Line 2: vehicle / driver / View Bill. */}
              <View style={styles.rowBottomLine}>
                <MiniChip
                  label={mat?.name || item.materialName || "⚠ Fix material"}
                  tone="brand"
                />
                <MiniChip label={`Qty ${displayQty}`} tone="neutral" />
                <MiniChip label={`₹${displayRate}`} tone="neutral" />
                {(() => {
                  // Stored distanceKm first (written at End Trip);
                  // fall back to a live pin-to-pin calc for trips
                  // saved before distanceKm was persisted.
                  const km =
                    item.distanceKm != null && item.distanceKm > 0
                      ? item.distanceKm
                      : tripRouteKm(item, loadingPoints);
                  if (km == null || km <= 0) return null;
                  // Tappable — opens the Trip Route popup with the
                  // Loading Point and Site Location details.
                  return (
                    <Pressable
                      testID={`trip-route-${item.id}`}
                      onPress={() => setRouteInfo(item)}
                      hitSlop={6}
                      style={({ pressed }) => pressed && { opacity: 0.7 }}
                    >
                      <MiniChip label={`📏 ${km} km`} tone="info" />
                    </Pressable>
                  );
                })()}
              </View>
              <View
                style={[styles.rowBottomLine, { flexWrap: "wrap", gap: 4 }]}
              >
                {veh ? (
                  <MiniChip label={veh.number} tone="info" compact />
                ) : item.vehicleNumber ? (
                  <MiniChip label={item.vehicleNumber} tone="info" compact />
                ) : null}
                {drv ? (
                  <MiniChip label={`👤 ${drv.name}`} tone="success" compact />
                ) : item.driverName ? (
                  <MiniChip label={`👤 ${item.driverName}`} tone="success" compact />
                ) : null}
                {/* Document links sit on this same row — plain text buttons
                    that open the photo popup. A missing weigh slip is
                    flagged with an error chip. */}
                {item.billPhoto ? (
                  <Pressable
                    testID={`trip-weigh-slip-${item.id}`}
                    onPress={() => setPhotoView(openTripPhotos(item, "billPhoto"))}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.viewDocBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="image-outline"
                      size={11}
                      color={colors.brand}
                    />
                    <Text style={styles.viewDocText}>View Slip</Text>
                  </Pressable>
                ) : (
                  <View
                    testID={`trip-miss-slip-${item.id}`}
                    style={styles.missSlipChip}
                  >
                    <Ionicons
                      name="alert-circle"
                      size={11}
                      color={colors.error}
                    />
                    <Text style={styles.missSlipText}>No Slip</Text>
                  </View>
                )}
                {item.royaltyPhoto ? (
                  <Pressable
                    testID={`trip-royalty-${item.id}`}
                    onPress={() => setPhotoView(openTripPhotos(item, "royaltyPhoto"))}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.viewDocBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="image-outline"
                      size={11}
                      color={colors.brand}
                    />
                    <Text style={styles.viewDocText}>View Royalty</Text>
                  </Pressable>
                ) : null}
                {/* POD — Proof of Delivery photo saved on the End Trip
                    sheet. Opens in the same photo preview popup. */}
                {item.podPhoto ? (
                  <Pressable
                    testID={`trip-pod-${item.id}`}
                    onPress={() => setPhotoView(openTripPhotos(item, "podPhoto"))}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.viewDocBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="checkmark-done-outline"
                      size={11}
                      color={colors.success}
                    />
                    <Text style={styles.viewDocText}>View POD</Text>
                  </Pressable>
                ) : null}
              </View>
              {(() => {
                // Prefer the driver who completed the loading step
                // (driver-completed loads) over the user who created
                // the original New trip.
                const creator = users.find(
                  (u) => u.id === (item.loadingByUserId || item.createdByUserId),
                );
                if (!creator) return null;
                const dt = new Date(item.createdAt);
                const dtStr = `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")}/${dt.getFullYear()}, ${dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
                return (
                  <Text style={styles.createdBy}>
                    Created by: {creator.name} — {dtStr}
                  </Text>
                );
              })()}
            </Pressable>
          );
        }}
      />

      <ActionSheet
        testID="trip-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={
          rowSheet.trip
            ? rowSheet.trip.status === "draft"
              ? "Draft Trip"
              : formatCurrency(rowSheet.trip.amount)
            : "Trip"
        }
        subtitle={
          rowSheet.trip
            ? `${customers.find((c) => c.id === rowSheet.trip!.customerId)?.name || "Customer"}  ${formatDate(rowSheet.trip.date)}`
            : undefined
        }
        actions={buildRowActions()}
      />

      <ConfirmPopup
        testID="trip-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title={
          confirmDel.trip?.status === "draft"
            ? "Delete this draft?"
            : "Delete this trip?"
        }
        subtitle="You can tap Undo within 5 seconds to bring it back."
        actions={[
          {
            key: "confirm",
            label:
              confirmDel.trip?.status === "draft"
                ? "Delete Draft"
                : "Delete Trip",
            icon: "🗑",
            tone: "danger",
            testID: "trip-confirm-delete-btn",
            onPress: async () => {
              if (!confirmDel.trip) return;
              const tid = confirmDel.trip.id;
              scheduleDelete(tid, () => deleteTrip(tid));
              setTrips((l) => l.filter((x) => x.id !== tid));
              toast.show("Trip deleted", "info", {
                durationMs: UNDO_MS,
                action: {
                  label: "Undo",
                  onPress: () => {
                    if (cancelDelete(tid)) {
                      toast.success("Trip restored");
                      load();
                    }
                  },
                },
              });
            },
          },
        ]}
      />

      <BillPhotoPreview
        testID="trips-bill-preview"
        photos={photoView?.photos}
        initialIndex={photoView?.index}
        visible={!!photoView}
        onClose={() => setPhotoView(null)}
      />

      {/* Trip Route details — read-only popup opened from the 📏 km
          chip. Shows the Loading Point and Site Location details. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={!!routeInfo}
        transparent
        animationType="fade"
        onRequestClose={() => setRouteInfo(null)}
      >
        <Pressable
          style={styles.routeBackdrop}
          onPress={() => setRouteInfo(null)}
        >
          <Pressable
            style={styles.routeCard}
            onPress={() => {}}
            testID="trip-route-popup"
          >
            <View style={styles.routeHeader}>
              <Ionicons name="navigate" size={20} color={colors.brandPrimary} />
              <Text style={styles.routeTitle}>Trip Route</Text>
            </View>
            {routeInfo ? (
              <>
                <View style={styles.routeSection}>
                  <Text style={styles.routeLabel}>LOADING POINT</Text>
                  <Text style={styles.routeValue}>
                    {routeInfo.loadingPointName || "Not set"}
                  </Text>
                  {routeInfo.loadingLat != null &&
                  routeInfo.loadingLng != null ? (
                    <Text style={styles.routeCoords}>
                      {routeInfo.loadingLat.toFixed(5)},{" "}
                      {routeInfo.loadingLng.toFixed(5)}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.routeArrowRow}>
                  <Ionicons name="arrow-down" size={14} color={colors.muted} />
                  {(() => {
                    const km =
                      routeInfo.distanceKm != null && routeInfo.distanceKm > 0
                        ? routeInfo.distanceKm
                        : tripRouteKm(routeInfo, loadingPoints);
                    return km != null && km > 0 ? (
                      <Text style={styles.routeKmText}>
                        📏 {km} km (approx)
                      </Text>
                    ) : null;
                  })()}
                </View>
                <View style={styles.routeSection}>
                  <Text style={styles.routeLabel}>SITE LOCATION</Text>
                  <Text style={styles.routeValue}>
                    {routeInfo.siteLandmark || "Not set"}
                  </Text>
                  {(routeInfo.deliveryAddress || "").trim() ? (
                    <Text style={styles.routeCoords}>
                      {routeInfo.deliveryAddress}
                    </Text>
                  ) : null}
                </View>
              </>
            ) : null}
            <Pressable
              testID="trip-route-close"
              onPress={() => setRouteInfo(null)}
              style={({ pressed }) => [
                styles.routeCloseBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.routeCloseText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Filter By — bottom sheet with categories. Tapping a category
          opens a scoped picker; the sheet then re-appears (state kept)
          so the user can stack multiple filters in one go. */}
      <ActionSheet
        testID="trips-filter-sheet"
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
            key: "status-all",
            label:
              filterStatus === "all"
                ? "Status: All ✓"
                : "Status: All",
            icon: "🧾",
            tone: filterStatus === "all" ? "brand" : "default",
            testID: "filter-status-all",
            onPress: () => setFilterStatus("all"),
          },
          {
            key: "status-draft",
            label:
              filterStatus === "draft"
                ? "Status: Draft ✓"
                : "Status: Draft",
            icon: "⏳",
            tone: filterStatus === "draft" ? "brand" : "default",
            testID: "filter-status-draft",
            onPress: () => setFilterStatus("draft"),
          },
          {
            key: "status-published",
            label:
              filterStatus === "published"
                ? "Status: Published ✓"
                : "Status: Published",
            icon: "✅",
            tone: filterStatus === "published" ? "brand" : "default",
            testID: "filter-status-published",
            onPress: () => setFilterStatus("published"),
          },
          {
            key: "customer",
            label: filterCustomerId
              ? `Customer: ${customers.find((c) => c.id === filterCustomerId)?.name || "—"}`
              : "Customer",
            icon: "👤",
            testID: "filter-open-customer",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("customer"), 150);
            },
          },
          {
            key: "material",
            label: filterMaterialId
              ? `Material: ${materials.find((m) => m.id === filterMaterialId)?.name || "—"}`
              : "Material",
            icon: "📦",
            testID: "filter-open-material",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("material"), 150);
            },
          },
          {
            key: "vehicle",
            label: filterVehicleId
              ? `Vehicle: ${vehicles.find((v) => v.id === filterVehicleId)?.number || "—"}`
              : "Vehicle",
            icon: "🚚",
            testID: "filter-open-vehicle",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("vehicle"), 150);
            },
          },
          {
            key: "driver",
            label: filterDriverId
              ? `Driver: ${drivers.find((d) => d.id === filterDriverId)?.name || "—"}`
              : "Driver",
            icon: "🧑‍✈️",
            testID: "filter-open-driver",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("driver"), 150);
            },
          },
          {
            key: "month",
            label: filterMonth
              ? `Month: ${monthOptions.find((m) => m.id === filterMonth)?.label || filterMonth}`
              : "Month",
            icon: "📅",
            testID: "filter-open-month",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("month"), 150);
            },
          },
          {
            key: "range",
            label:
              filterFrom || filterTo
                ? `Dates: ${filterFrom || "…"} → ${filterTo || "…"}`
                : "Custom Date Range…",
            icon: "🗓",
            testID: "filter-open-range",
            onPress: () => {
              setFilterOpen(false);
              setDateRangeDraft({ from: filterFrom, to: filterTo });
              setTimeout(() => setDateRangeOpen(true), 150);
            },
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

      <PickerModal
        visible={filterPicker === "customer"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name }))}
        onSelect={(id) => {
          setFilterCustomerId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-customer"
      />
      <PickerModal
        visible={filterPicker === "material"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          setFilterMaterialId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-material"
      />
      <PickerModal
        visible={filterPicker === "vehicle"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => {
          setFilterVehicleId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-vehicle"
      />
      <PickerModal
        visible={filterPicker === "driver"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Driver"
        options={drivers.map((d) => ({ id: d.id, label: d.name }))}
        onSelect={(id) => {
          setFilterDriverId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-driver"
      />
      <PickerModal
        visible={filterPicker === "month"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Month"
        options={monthOptions}
        onSelect={(id) => {
          setFilterMonth(id);
          // Month and custom range are mutually exclusive — picking a
          // month clears any custom window.
          setFilterFrom("");
          setFilterTo("");
          setFilterPicker(null);
        }}
        testID="picker-filter-month"
      />

      {/* Custom date range — two DateFields + Apply. Setting a range
          clears the Month filter so the two windows never overlap. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={dateRangeOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDateRangeOpen(false)}
      >
        <Pressable
          style={styles.rangeBackdrop}
          onPress={() => setDateRangeOpen(false)}
        />
        <View style={styles.rangeCard} testID="trips-date-range-modal">
          <Text style={styles.rangeTitle}>Custom Date Range</Text>
          {/* Quick presets — one tap fills From/To and applies. */}
          <View style={styles.presetRow}>
            {(
              [
                ["today", "Today"],
                ["thisWeek", "This Week"],
                ["lastWeek", "Last Week"],
              ] as const
            ).map(([key, label]) => (
              <Pressable
                key={key}
                testID={`trips-range-preset-${key}`}
                onPress={() => {
                  const fmt = (d: Date) =>
                    `${String(d.getDate()).padStart(2, "0")}-${String(
                      d.getMonth() + 1,
                    ).padStart(2, "0")}-${d.getFullYear()}`;
                  const now = new Date();
                  let from = new Date(now);
                  let to = new Date(now);
                  if (key === "thisWeek") {
                    // Monday → today
                    from.setDate(now.getDate() - ((now.getDay() + 6) % 7));
                  } else if (key === "lastWeek") {
                    // Previous Monday → Sunday
                    const dow = (now.getDay() + 6) % 7;
                    from = new Date(now);
                    from.setDate(now.getDate() - dow - 7);
                    to = new Date(from);
                    to.setDate(from.getDate() + 6);
                  }
                  setFilterFrom(fmt(from));
                  setFilterTo(fmt(to));
                  setFilterMonth(null); // one window at a time
                  setDateRangeOpen(false);
                }}
                style={({ pressed }) => [
                  styles.presetChip,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.presetChipText}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <DateField
            testID="trips-range-from"
            label="From"
            value={dateRangeDraft.from}
            onChange={(v) => setDateRangeDraft((d) => ({ ...d, from: v }))}
          />
          <View style={{ height: spacing.md }} />
          <DateField
            testID="trips-range-to"
            label="To"
            value={dateRangeDraft.to}
            onChange={(v) => setDateRangeDraft((d) => ({ ...d, to: v }))}
          />
          <View style={styles.rangeActions}>
            <Pressable
              testID="trips-range-clear"
              onPress={() => {
                setFilterFrom("");
                setFilterTo("");
                setDateRangeOpen(false);
              }}
              style={({ pressed }) => [
                styles.rangeBtnGhost,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.rangeBtnGhostText}>Clear</Text>
            </Pressable>
            <Pressable
              testID="trips-range-apply"
              onPress={() => {
                const from = dateRangeDraft.from.trim();
                const to = dateRangeDraft.to.trim();
                if (from || to) setFilterMonth(null); // one window at a time
                setFilterFrom(from);
                setFilterTo(to);
                setDateRangeOpen(false);
              }}
              style={({ pressed }) => [
                styles.rangeBtnPrimary,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.rangeBtnPrimaryText}>Apply</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Removable chip used in the applied-filters row above the list. */
function FilterChip({
  label,
  onClear,
  testID,
}: {
  label: string;
  onClear: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.filterChip}>
      <Text style={styles.filterChipText} numberOfLines={1}>
        {label}
      </Text>
      <Pressable
        testID={testID}
        onPress={onClear}
        hitSlop={8}
        style={styles.filterChipClose}
      >
        <Ionicons name="close" size={12} color={colors.brandPrimary} />
      </Pressable>
    </View>
  );
}

/**
 * Compact chip used in the two-line trip detail block. Same tonal
 * palette as the shared `Chip` component but with tighter padding
 * and a smaller font so we can fit material / qty / rate / km on a
 * single row on 360dp phones without wrapping.
 */
function MiniChip({
  label,
  tone = "neutral",
  compact = false,
}: {
  label: string;
  tone?: "neutral" | "success" | "danger" | "info" | "brand";
  /** Slightly smaller chip — used on the crowded vehicle/driver/docs row. */
  compact?: boolean;
}) {
  const p = miniChipPalette(tone);
  return (
    <View
      style={[
        miniChipStyles.chip,
        compact && miniChipStyles.chipCompact,
        { backgroundColor: p.bg, borderColor: p.border },
      ]}
    >
      <Text
        style={[
          miniChipStyles.chipText,
          compact && miniChipStyles.chipTextCompact,
          { color: p.fg },
        ]}
        // Full text always — no numberOfLines/ellipsize cutting.
        // Cap system font scaling so enlarged phone font settings
        // can't blow up the card layout (same rule as GST cards).
        maxFontSizeMultiplier={1.1}
      >
        {label}
      </Text>
    </View>
  );
}

function miniChipPalette(
  tone: "neutral" | "success" | "danger" | "info" | "brand",
) {
  switch (tone) {
    case "success":
      return {
        bg: colors.successBg,
        fg: colors.success,
        border: colors.successBg,
      };
    case "danger":
      return { bg: colors.errorBg, fg: colors.error, border: colors.errorBg };
    case "info":
      return {
        bg: colors.brandTertiary,
        fg: colors.info,
        border: colors.brandSecondary,
      };
    case "brand":
      return {
        bg: colors.brandSecondary,
        fg: colors.onBrandSecondary,
        border: colors.brandSecondary,
      };
    default:
      return {
        bg: colors.surfaceTertiary,
        fg: colors.onSurfaceTertiary,
        border: colors.border,
      };
  }
}

const miniChipStyles = StyleSheet.create({
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    borderWidth: 1,
    // No flexShrink here — a chip must always size to its full label.
    // The parent row wraps, so overflow moves whole chips to the next
    // line instead of truncating "M.Sand" → "M.Sa…".
  },
  chipText: {
    fontFamily: monoFont,
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  chipCompact: {
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  chipTextCompact: {
    fontSize: 10.5,
  },
});



const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.brand,
  },
  title: {
    fontSize: 20,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: -0.3,
  },
  greetText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#fff",
    letterSpacing: -0.1,
  },
  greetSub: {
    fontSize: 11,
    fontWeight: "700",
    color: "#CBD5E1",
    marginTop: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  addBtn: {
    // White-on-navy pill — matches the P&L header "+ Expense" CTA so it
    // stays clearly visible on the brand background.
    backgroundColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  addBtnText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  iconAction: {
    width: 32,
    height: 32,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
    position: "relative",
  },
  searchWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  filterBadge: {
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
  filterBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  filterChipsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: spacing.sm,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandPrimary,
    borderWidth: 1,
    paddingLeft: 8,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 260,
  },
  filterChipText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  filterChipClose: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  resetAllBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  resetAllText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.error,
    textDecorationLine: "underline",
  },
  rangeBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
  },
  rangeCard: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    top: "25%",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  rangeTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: spacing.md,
  },
  presetRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  presetChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  rangeActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  rangeBtnGhost: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rangeBtnGhostText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
  },
  rangeBtnPrimary: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
  },
  rangeBtnPrimaryText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  segmentWrap: {
    // Same card language as Manage / GST Statement: white card, thin
    // border, solid brand fill on the active tab.
    flexDirection: "row",
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 4,
    borderRadius: radius.md - 2,
    backgroundColor: "transparent",
  },
  segmentBtnActive: {
    backgroundColor: colors.brandPrimary,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
  },
  segmentTextActive: {
    color: colors.onBrandPrimary,
  },
  segmentPill: {
    minWidth: 20,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentPillActive: {
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  segmentPillText: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onBrandSecondary,
  },
  segmentPillTextActive: {
    color: colors.onBrandPrimary,
  },
  search: {
    flex: 1,
    // minWidth: 0 — without it the input refuses to shrink below its
    // placeholder's intrinsic width; on phones with enlarged system
    // fonts the whole search row then overflows past the card edge
    // (client report, Oct 2026).
    minWidth: 0,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    // Fixed height (not paddingVertical) — a tall padding-built input let
    // the placeholder paint a clipped second "ghost" line under the text
    // on some renderers (client report: dots under the search box).
    height: 48,
    // Shared input typography — matches Field/SelectRow/Picker search.
    fontSize: 16,
    color: colors.onSurface,
  },
  loadsCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    marginBottom: spacing.xs,
  },
  loadsPeriod: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  loadsRow: { flexDirection: "row", alignItems: "center" },
  loadsCell: { flex: 1, minWidth: 0 },
  loadsDivider: {
    width: 1,
    alignSelf: "stretch",
    backgroundColor: colors.border,
    marginHorizontal: spacing.sm,
  },
  loadsLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.5,
    color: colors.muted,
  },
  loadsValue: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    marginTop: 2,
  },
  loadsOf: { fontSize: 12, fontWeight: "700", color: colors.muted },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  cardDraft: {
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
  },
  draftPillRow: {
    marginBottom: spacing.sm,
    flexDirection: "row",
  },
  draftPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  draftPillText: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  metaPillMuted: {
    backgroundColor: "#FEF3C7",
    color: "#92400E",
    borderColor: "#FDE68A",
    borderWidth: 1,
  },
  siteRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    gap: 4,
  },
  siteIcon: { fontSize: 12 },
  siteText: {
    flex: 1,
    fontSize: 12,
    color: colors.onSurfaceSecondary,
    fontWeight: "600",
  },
  routeBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  routeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 420,
    gap: spacing.sm,
  },
  routeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: spacing.xs,
  },
  routeTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
  },
  routeSection: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 2,
  },
  routeLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  routeValue: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  routeCoords: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
    lineHeight: 17,
  },
  routeArrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: spacing.md,
  },
  routeKmText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.info,
  },
  routeCloseBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.brand,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
  },
  routeCloseText: {
    color: colors.onBrand,
    fontSize: 14,
    fontWeight: "800",
  },
  createdBy: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    fontSize: 11,
    color: colors.muted,
    fontStyle: "italic",
  },
  iconBtnLegacy: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  userChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
    maxWidth: "100%",
  },
  userChipText: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  sectionSub: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sectionTotal: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.brand,
  },
  viewDocBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  viewDocText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 10,
    letterSpacing: 0.2,
  },
  missSlipChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    backgroundColor: colors.errorBg,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  missSlipText: {
    color: colors.error,
    fontWeight: "800",
    fontSize: 10,
    letterSpacing: 0.2,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  custName: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  amount: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "800",
    color: colors.error,
  },
  rowMid: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 4,
  },
  meta: { fontSize: 11, color: colors.muted },
  metaPill: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  metaDot: { color: colors.muted, marginHorizontal: 4 },
  rowBottom: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  rowBottomLine: {
    flexDirection: "row",
    // Wrap so detail chips (material / qty / rate / km) move to the
    // next line instead of shrinking and cutting their text off —
    // client requirement: always show the FULL text.
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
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
  // ── Supervisor "My Wallet" card (Trips home) ───────────────────
  walletCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  walletIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  walletLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  walletAmt: {
    fontSize: 22,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  walletSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.brandPrimary,
    opacity: 0.75,
    marginTop: 2,
  },
});
