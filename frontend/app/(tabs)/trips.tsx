import { SegmentTabs } from "../../src/SegmentTabs";
import { SearchBar } from "../../src/SearchBar";
import { useDarkStatusBar } from "../../src/useDarkStatusBar";
import { ConfirmPopup } from "../../src/ActionPopup";
import { formatDate as fmtDateStd, formatDateTime, fmtTime } from "../../src/dateFormat";
import { customerBadge } from "../../src/gstin";
import { PrimaryFab, useFabCollapse } from "../../src/PrimaryFab";
import { useTripExpenseDeleteNote } from "../../src/useTripExpenseDeleteNote";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  SectionList,
  StyleSheet,
  View,
  Platform,
} from "react-native";
import { Modal } from "../../src/AppModal";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import { apiList } from "../../src/api";
import {
  formatDcNo,
  deleteTrip,
  formatCurrency,
  formatDate,
  getMyAdminScope,
  listCustomers,
  updateTrip,
  listDrivers,
  listLoadingPoints,
  listSuppliers,
  listMaterials,
  listQuotes,
  listTrips,
  listUsers,
  listVehicles,
  getTripLinkedExpenses,
} from "../../src/store";
import type { Customer, Driver, LoadingPoint, Material, QuoteRecord, Trip, User, Vehicle } from "../../src/types";
import { tripSupplierInfo } from "../../src/tripSupplier";
import { colors, listCard, monoFont, radius, spacing } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { NewTripHighlight, NEW_TRIP_FLASH_MS, waitCardFadeOut } from "../../src/NewTripHighlight";
import { takeNewTrip } from "../../src/newTripFlash";
import { PickerModal } from "../../src/Picker";
import { DateField } from "../../src/DateField";
import { BillPhotoPreview, openTripPhotos, type PreviewPhoto } from "../../src/BillPhotoPreview";
import { tripRouteKm } from "../../src/TripDistanceRow";
import { useAuth } from "../../src/auth";
import { useBusinessType, useIsSupplier } from "../../src/useIsSupplier";
import { QuickSaleSheet } from "../../src/QuickSaleSheet";
import { podItemsPatch } from "../../src/BillPhotoPreview";
import { markNewTrip } from "../../src/newTripFlash";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import { fullResync, pendingEntityIds, usePoll, useSyncedLoader } from "../../src/sync";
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

const CUR_MONTH = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`;
};
const monthLabel = (ym: string) =>
  `${MONTHS[Number(ym.slice(5, 7)) - 1] || ym.slice(5, 7)} ${ym.slice(0, 4)}`;

/** True when a "place name" is really raw coordinates. */
const isCoordsName = (s?: string | null) =>
  !!s && /^-?\d+(\.\d+)?(\s*,\s*-?\d+(\.\d+)?)?$/.test(s.trim());

/** ₹ amount, always 2 decimals so every amount on the page lines up. */
const money = (n: number) => formatCurrency(n);

export default function TripsScreen() {
  const insets = useSafeAreaInsets();
  useDarkStatusBar();
  const router = useRouter();
  const { user: me } = useAuth();
  // Deep link from Home "Needs Attention" → /trips?tab=draft.
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const isSupervisor = me?.role === "supervisor";
  // Material Supply has no loading points → no "missing loading point" flags.
  const isSupplier = useIsSupplier();
  // "both" also runs its own trucks, so it keeps the vehicle pill too.
  const bizType = useBusinessType();
  const isVehicleOwner = bizType === "vehicle_owner" || bizType === "both";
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
  const [suppliers, setSuppliers] = useState<Customer[]>([]);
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
  // Summary "missing loading point" tap → show only those loads.
  const [lpOnly, setLpOnly] = useState(false);
  // Month bar (YYYY-MM) — the list and the tiles show this month only
  // (unless a custom date range is set in the filter sheet).
  const [viewMonth, setViewMonth] = useState<string>(CUR_MONTH);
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
  // All Trips view — segmented All / GST / Non-GST tabs for the selected
  // month, plus the Drafts approval queue (icon button). Derived from live
  // trip data, so a trip moves automatically when its status or bill
  // type changes.
  const [tripTab, setTripTab] = useState<"draft" | "all" | "non_gst" | "gst">(
    () => (me?.role === "supervisor" ? "draft" : "all"),
  );
  // Role may load after first render — pick the default view once.
  const tabDefaulted = useRef(!!me);
  useEffect(() => {
    if (tabDefaulted.current || !me) return;
    tabDefaulted.current = true;
    setTripTab(me.role === "supervisor" ? "draft" : "all");
  }, [me]);
  useEffect(() => {
    if (tabParam === "draft") {
      tabDefaulted.current = true;
      setTripTab("draft");
    }
  }, [tabParam]);
  const [rowSheet, setRowSheet] = useState<{ open: boolean; trip?: Trip }>({ open: false });
  // Draft "Add Sale" → quick sale sheet (full form one tap away).
  const [saleTrip, setSaleTrip] = useState<Trip | null>(null);
  const photoClosedAt = useRef(0);
  // Linked expenses of the trip open in the details sheet (Net Profit).
  const [sheetExp, setSheetExp] = useState<{ count: number; total: number } | null>(null);
  useEffect(() => {
    const id = rowSheet.open ? rowSheet.trip?.id : undefined;
    setSheetExp(null);
    if (!id) return;
    let alive = true;
    getTripLinkedExpenses(id).then((r) => {
      if (alive) setSheetExp(r);
    });
    return () => {
      alive = false;
    };
  }, [rowSheet.open, rowSheet.trip?.id]);
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; trip?: Trip }>({ open: false });
  const tripExpNote = useTripExpenseDeleteNote(confirmDel.open ? confirmDel.trip?.id : null);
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

  const load = useCallback(async (localOnly?: boolean) => {
    try {
      await loadInner(localOnly === true);
    } catch (e) {
      console.warn("Trips load failed", e);
    } finally {
      // Never leave the screen stuck on the skeleton.
      setFirstLoadDone(true);
    }
  }, []);

  const loadInner = async (localOnly: boolean) => {
    // SERVER-FIRST: fetch trips directly from the backend so every
    // device logged into the same admin displays the EXACT same list.
    // Local cache is only a fallback for offline (and the instant
    // first paint via `localOnly`).
    let serverTrips: Trip[] | null = null;
    if (!localOnly) try {
      // 15s cap — on a weak signal fall back to the cache instead of hanging.
      const raw = await Promise.race([
        apiList<Trip>("trips"),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 15000)),
      ]);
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
    const [c, m, v, dr, us, qs, lp, sups] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listUsers(),
      listQuotes(),
      listLoadingPoints(),
      listSuppliers(),
    ]);
    setSuppliers(sups);
    let t = serverTrips ?? (await listTrips());
    // Date-mismatch fix (Jun 2026): an edit not yet synced (e.g. a new DC
    // date saved offline / moments ago) exists only in the local cache —
    // which Customer Details reads. Overlay those pending local rows on the
    // server list so both pages always show the same date & grouping.
    if (serverTrips) {
      const [local, pending] = await Promise.all([listTrips(), pendingEntityIds("trips")]);
      if (pending.size) {
        const localById = new Map(local.map((x) => [x.id, x]));
        const seen = new Set<string>();
        t = serverTrips.map((x) => {
          seen.add(x.id);
          return pending.has(x.id) && localById.get(x.id) ? localById.get(x.id)! : x;
        });
        for (const x of local) if (pending.has(x.id) && !seen.has(x.id)) t.push(x);
      }
    }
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
  };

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

  const [flashId, setFlashId] = useState<string | null>(null);
  const [fadingId, setFadingId] = useState<string | null>(null);
  const flashScrolled = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // Freshly added load → highlight it once (slide-in + green flash).
      const fresh = takeNewTrip();
      let flashTimer: ReturnType<typeof setTimeout> | undefined;
      if (fresh) {
        flashScrolled.current = false;
        setFlashId(fresh);
        flashTimer = setTimeout(() => setFlashId((c) => (c === fresh ? null : c)), NEW_TRIP_FLASH_MS + 500);
      }
      // On every entry into the Trips screen force a FULL resync
      // (ignore last-sync timestamp) so this device pulls every trip
      // for the current admin scope from the backend. This is the
      // guarantee that all devices logged into the same account show
      // identical Trips + Drafts, regardless of how stale their local
      // last-sync timestamp is. Local storage is only an offline cache.
      (async () => {
        // Instant paint from the offline cache, then refresh from server.
        await load(true);
        try {
          await Promise.race([
            fullResync(),
            new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 20000)),
          ]);
        } catch {
          /* offline — fall back to local cache */
        }
        await load();
      })();
      return () => {
        if (flashTimer) clearTimeout(flashTimer);
        setFlashId(null);
      };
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

  // Operational trips in scope — only trips that have actually been
  // loaded (draft) or completed (published). Pre-loading (`new`,
  // `loading`) and cancelled trips stay in Trip Overview. Supervisors
  // only ever see their own work.
  const scopedAll = useMemo(() => {
    const opTrips = trips.filter(
      (t) =>
        !(t as any).deleted &&
        t.status !== "new" &&
        t.status !== "loading" &&
        t.status !== "cancelled",
    );
    return isSupervisor
      ? opTrips.filter((t) => t.createdByUserId === me?.id)
      : opTrips;
  }, [trips, isSupervisor, me?.id]);

  // Period: a custom date range (filter sheet) overrides the month bar.
  const hasRange = !!(filterFrom || filterTo);
  const inPeriod = useMemo(() => {
    const dmyMs = (dmy: string, end: boolean) => {
      const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      if (!m) return null;
      return new Date(+m[3], +m[2] - 1, +m[1], end ? 23 : 0, end ? 59 : 0, end ? 59 : 0, end ? 999 : 0).getTime();
    };
    const fromMs = filterFrom ? dmyMs(filterFrom, false) : null;
    const toMs = filterTo ? dmyMs(filterTo, true) : null;
    return (t: Trip) => {
      if (fromMs != null || toMs != null) {
        // Custom date range — inclusive on both ends.
        const ts = new Date(t.date).getTime();
        if (isNaN(ts)) return false;
        if (fromMs != null && ts < fromMs) return false;
        if (toMs != null && ts > toMs) return false;
        return true;
      }
      return tripDayKey(t.date).slice(0, 7) === viewMonth;
    };
  }, [filterFrom, filterTo, viewMonth]);

  // "Filter by" selections + search (everything except tab and period).
  const narrowed =
    !!query.trim() ||
    !!filterCustomerId ||
    !!filterMaterialId ||
    !!filterVehicleId ||
    !!filterDriverId ||
    filterStatus !== "all";
  const matchesFilters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (t: Trip) => {
      if (filterCustomerId && t.customerId !== filterCustomerId) return false;
      if (filterMaterialId && t.materialId !== filterMaterialId) return false;
      if (filterVehicleId && t.vehicleId !== filterVehicleId) return false;
      if (filterDriverId && t.driverId !== filterDriverId) return false;
      if (filterStatus === "draft" && t.status !== "draft") return false;
      if (filterStatus === "published" && !(t.status === "published" || !t.status)) return false;
      if (!q) return true;
      const cust = customers.find((c) => c.id === t.customerId);
      const mat = materials.find((m) => m.id === t.materialId);
      const veh = vehicles.find((v) => v.id === t.vehicleId);
      const drv = drivers.find((d) => d.id === t.driverId);
      return (
        (cust?.name || t.customerName || "").toLowerCase().includes(q) ||
        (mat?.name || t.materialName || "").toLowerCase().includes(q) ||
        (veh?.number || t.vehicleNumber || "").toLowerCase().includes(q) ||
        (drv?.name || t.driverName || "").toLowerCase().includes(q) ||
        (t.dcNo ? `dc ${formatDcNo(t.dcNo)} ${t.dcNo}` : "").toLowerCase().includes(q) ||
        formatDate(t.date).toLowerCase().includes(q)
      );
    };
  }, [
    query,
    customers,
    materials,
    vehicles,
    drivers,
    filterCustomerId,
    filterMaterialId,
    filterVehicleId,
    filterDriverId,
    filterStatus,
  ]);

  const isDraftT = (t: Trip) => t.status === "draft";
  const isGstT = (t: Trip) => t.status !== "draft" && t.billType === "gst";
  // Non-GST: published trips never marked GST (legacy trips with no
  // billType land here too).
  const isNonGstT = (t: Trip) => t.status !== "draft" && t.billType !== "gst";

  // Month tiles: Total = Non-GST + GST (drafts are not loads yet).
  // Each tile: count after filters/search, period total ("of Y"), amount.
  const tiles = useMemo(() => {
    const byPurchase = (t: Trip) => isSupervisor || t.status === "draft";
    const amt = (l: Trip[]) =>
      l.reduce(
        (s, t) =>
          s + (byPurchase(t) ? (t.purchaseQuantity || 0) * (t.purchaseRate || 0) : t.amount || 0),
        0,
      );
    const periodTrips = scopedAll.filter((t) => !isDraftT(t) && inPeriod(t));
    const shown = periodTrips.filter(matchesFilters);
    // GST invoices raised directly (not converted from trips) are loads too
    // — same rule as the customer cards and Home, so all counts agree.
    const linked = new Set(scopedAll.map((t) => t.invoicedInInvoiceId).filter(Boolean));
    const directInv = isSupervisor
      ? []
      : invoices.filter(
          (q) =>
            q.documentType === "invoice" &&
            !!q.customerId &&
            !linked.has(q.id) &&
            !!q.date &&
            inPeriod({ date: `${q.date.slice(0, 10)}T00:00:00` } as Trip),
        );
    const invLoads = directInv.reduce((s, q) => s + (q.items?.length || 0), 0);
    const invAmt = directInv.reduce((s, q) => s + (Number(q.total) || 0), 0);
    // Summary = exactly the rows in the list below for the selected tab.
    // Loads billed straight on GST invoices aren't trip rows, so they are
    // reported separately on the "billed on GST invoices" note.
    const mk = (pred: (t: Trip) => boolean) => {
      const l = shown.filter(pred);
      return {
        count: l.length,
        total: periodTrips.filter(pred).length,
        amount: amt(l),
      };
    };
    return {
      all: mk(() => true),
      non_gst: mk(isNonGstT),
      gst: mk(isGstT),
      invLoads,
      invAmt,
      invCount: directInv.length,
    };
  }, [scopedAll, inPeriod, matchesFilters, isSupervisor, invoices]);

  // Drafts are an approval queue — listed across ALL months; the badge
  // follows search / filters so it matches the Drafts list.
  const draftCount = useMemo(
    () => scopedAll.filter((t) => isDraftT(t) && matchesFilters(t) && (!hasRange || inPeriod(t))).length,
    [scopedAll, matchesFilters, hasRange, inPeriod],
  );

  const filtered = useMemo(() => {
    if (tripTab === "draft") {
      return scopedAll.filter(
        (t) => isDraftT(t) && matchesFilters(t) && (!hasRange || inPeriod(t)),
      );
    }
    const pred = tripTab === "gst" ? isGstT : tripTab === "non_gst" ? isNonGstT : (t: Trip) => !isDraftT(t);
    return scopedAll.filter((t) => pred(t) && inPeriod(t) && matchesFilters(t));
  }, [scopedAll, tripTab, inPeriod, matchesFilters, hasRange]);
  const lacksLp = useCallback(
    (t: Trip) => t.status !== "draft" && !t.loadingPointName && !loadingPoints.some((l) => l.id === t.loadingPointId),
    [loadingPoints],
  );
  const listed = useMemo(
    () => (lpOnly && tripTab !== "draft" ? filtered.filter(lacksLp) : filtered),
    [filtered, lpOnly, tripTab, lacksLp],
  );

  // Distinct months (YYYY-MM) present in the loaded trip set (plus the
  // current month) — used by the month picker.
  const monthOptions = useMemo(() => {
    const s = new Set<string>([CUR_MONTH()]);
    for (const t of trips) {
      const k = tripDayKey(t.date).slice(0, 7);
      if (k) s.add(k);
    }
    return Array.from(s)
      .sort((a, b) => (a < b ? 1 : -1))
      .map((k) => ({ id: k, label: monthLabel(k) }));
  }, [trips]);

  // Count of active filter dimensions (excluding search; the month bar
  // is always set so it is not a "filter").
  const activeFilterCount =
    (filterCustomerId ? 1 : 0) +
    (filterMaterialId ? 1 : 0) +
    (filterVehicleId ? 1 : 0) +
    (filterDriverId ? 1 : 0) +
    (filterStatus !== "all" ? 1 : 0) +
    (hasRange ? 1 : 0);

  const shortDmy = (dmy: string) => {
    const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    return m ? fmtDateStd(dmy) : "…";
  };
  const periodLabel = hasRange
    ? `${filterFrom ? shortDmy(filterFrom) : "…"} – ${filterTo ? shortDmy(filterTo) : "…"}`
    : monthLabel(viewMonth);
  const shiftMonth = (delta: number) => {
    const [y, m] = viewMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    let next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (next > CUR_MONTH()) {
      if (!hasRange) return;
      next = viewMonth; // range active: arrow just returns to the month view
    }
    setFilterFrom("");
    setFilterTo("");
    setViewMonth(next);
    // Drafts ignore the month — changing month means "show loads".
    if (tripTab === "draft") setTripTab("all");
  };

  const resetFilters = useCallback(() => {
    setFilterCustomerId(null);
    setFilterMaterialId(null);
    setFilterVehicleId(null);
    setFilterDriverId(null);
    setFilterStatus("all");
    setFilterFrom("");
    setFilterTo("");
  }, []);

  // Published loads in view with no loading point (one summary warning).
  const missingLp = filtered.filter(lacksLp).length;
  // Nothing left to show → drop the "missing only" view automatically.
  useEffect(() => {
    if (lpOnly && missingLp === 0) setLpOnly(false);
  }, [lpOnly, missingLp]);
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
    for (const t of listed) {
      const key = tripDayKey(t.date);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push(t);
    }
    const keys = Array.from(byDay.keys()).sort((a, b) => (a < b ? 1 : -1));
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
              (t.status === "draft" && !(Number(t.quantity) > 0 && Number(t.rate) > 0)
                ? (t.purchaseQuantity || 0) * (t.purchaseRate || 0)
                : t.amount),
            0,
          );
      const draftCount = items.filter((t) => t.status === "draft").length;
      const d = new Date(`${k}T00:00:00`);
      const label =
        k && !isNaN(d.getTime())
          ? fmtDateStd(d)
          : "Unscheduled";
      return { key: k, title: label, total, data: items, draftCount };
    });
  }, [listed, isSupervisor]);

  const listRef = useRef<SectionList<Trip, any>>(null);
  const fab = useFabCollapse();
  useEffect(() => {
    if (!flashId || flashScrolled.current) return;
    for (let s = 0; s < sections.length; s++) {
      const i = sections[s].data.findIndex((t) => t.id === flashId);
      if (i >= 0) {
        flashScrolled.current = true;
        // Already first in the list → it's visible; don't hide the header.
        if (s === 0 && i === 0) return;
        setTimeout(() => {
          try {
            listRef.current?.scrollToLocation({ sectionIndex: s, itemIndex: i, viewOffset: 80, animated: true });
          } catch {
            /* layout not ready — the card still flashes */
          }
        }, 150);
        return;
      }
    }
  }, [flashId, sections]);

  // Full load details shown at the top of the row bottom sheet (the
  // compact card only carries the essentials). Photo / route buttons
  // close the sheet first so their popups never open behind it.
  const fromSheet = (fn: () => void) => {
    setRowSheet({ open: false });
    setTimeout(fn, 250);
  };
  /** "Ravi · 28/10/2026, 10:45 AM" — who created/loaded the trip and when.
   *  Falls back to the name stamped on the trip (or me) when the user list
   *  doesn't include the creator; time-only when no name is known. */
  const createdInfo = (t: Trip): string => {
    const uid = t.loadingByUserId || t.createdByUserId;
    const u = users.find((x) => x.id === uid);
    const name =
      u?.name ||
      t.loadingByName ||
      t.createdByName ||
      (uid && uid === me?.id ? me?.name : "") ||
      "";
    // Role tag so "Created by" reads clearly: "Ravi (Driver)".
    const role = u?.role || (uid && uid === me?.id ? me?.role : undefined) || (t.loadingByUserId ? "driver" : undefined);
    const roleLabel =
      role === "driver"
        ? "Driver"
        : role === "supervisor"
          ? "Supervisor"
          : role === "admin" || role === "super_admin"
            ? "Admin"
            : "";
    const who = name ? (roleLabel ? `${name} (${roleLabel})` : name) : "";
    const dt = t.createdAt ? new Date(t.createdAt) : null;
    const when =
      dt && !isNaN(dt.getTime())
        ? formatDateTime(dt)
        : "";
    return [who, when].filter(Boolean).join(" · ");
  };

  const renderTripDetails = (t: Trip) => {
    const veh = vehicles.find((v) => v.id === t.vehicleId);
    const drv = drivers.find((d) => d.id === t.driverId);
    const km =
      t.distanceKm != null && t.distanceKm > 0 ? t.distanceKm : tripRouteKm(t, loadingPoints);
    const pAmt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
    const vNum = veh?.number || t.vehicleNumber;
    const dName = drv?.name || t.driverName;
    const expTotal = sheetExp?.total || 0;
    // Net Profit = Sale − Purchase − linked Expenses (admin, approved trips).
    const showProfit = !isSupervisor && t.status !== "draft";
    const profit = +((t.amount || 0) - pAmt - expTotal).toFixed(2);
    // Icon · label on the left, value (or pill) on the right.
    const detLine = (
      key: string,
      icon: string,
      label: string,
      value: React.ReactNode,
      opts?: { testID?: string; onPress?: () => void; highlight?: boolean },
    ) => {
      const Wrap: any = opts?.onPress ? Pressable : View;
      return (
        <Wrap
          key={key}
          testID={opts?.testID}
          onPress={opts?.onPress}
          style={[styles.detRow, opts?.highlight && styles.detRowSale]}
        >
          <Ionicons name={icon as any} size={17} color={opts?.highlight ? colors.success : colors.muted} />
          <Text style={[styles.detLabel, opts?.highlight && { color: colors.success }]}>{label}</Text>
          <View style={styles.detValWrap}>
            {typeof value === "string" ? (
              <Text
                style={[styles.detValue, opts?.highlight && { color: colors.success }]}
                numberOfLines={1}
              >
                {value}
              </Text>
            ) : (
              value
            )}
          </View>
        </Wrap>
      );
    };
    const pill = (text: string, tone: "brand" | "error" | "muted", icon?: string) => (
      <View
        style={[
          styles.detPill,
          tone === "error" && styles.detPillErr,
          tone === "muted" && { backgroundColor: colors.surfaceTertiary },
        ]}
      >
        {icon ? <Ionicons name={icon as any} size={14} color={tone === "error" ? colors.error : colors.brand} /> : null}
        <Text
          style={[
            styles.detPillText,
            tone === "error" && { color: colors.error },
            tone === "muted" && { color: colors.muted },
          ]}
          numberOfLines={1}
        >
          {text}
        </Text>
      </View>
    );
    const docLine = (
      id: string,
      icon: string,
      label: string,
      linkText: string,
      field: "billPhoto" | "royaltyPhoto" | "podPhoto",
    ) =>
      t[field]
        ? detLine(id, icon, label, pill(linkText, "brand", "eye-outline"), {
            testID: id,
            onPress: () => fromSheet(() => setPhotoView(openTripPhotos(t, field))),
          })
        : detLine(
            id,
            icon,
            label,
            field === "billPhoto" || field === "podPhoto" ? (
              <View testID={`${id}-missing`}>
                {pill(field === "billPhoto" ? "No Slip" : "No POD", field === "billPhoto" ? "error" : "muted")}
              </View>
            ) : (
              <Text testID={`${id}-missing`} style={[styles.detValue, { color: colors.muted }]}>—</Text>
            ),
          );
    // Purchase / Sale: label + total on top (shown once), "QTY × Rate"
    // underneath (wraps instead of truncating on narrow phones).
    const amtLine = (key: string, label: string, qty: number, rate: number, total: number, sale?: boolean) => (
      <View key={key} testID={`sheet-${key}-row`} style={[styles.amtRow, sale && styles.detRowSale]}>
        <View style={styles.amtTop}>
          <Ionicons name="cart-outline" size={17} color={sale ? colors.success : colors.muted} />
          <Text style={[styles.detLabel, { flex: 1 }, sale && { color: colors.success }]}>{label}</Text>
          <Text style={[styles.detValue, { flexShrink: 0 }, sale && { color: colors.success }]}>
            {money(total)}
          </Text>
        </View>
        <Text style={styles.amtCalc} testID={`sheet-${key}-calc`}>
          {`Qty ${+(+qty || 0).toFixed(3)} × ${money(rate)}`}
        </Text>
      </View>
    );
    return (
      <View testID="trip-details-sheet">
        <View style={styles.detBox}>
          {vNum ? detLine("veh", "car-outline", "Vehicle", pill(vNum, "brand")) : null}
          {dName ? detLine("drv", "person-outline", "Driver", dName) : null}
          {t.loadingPointName
            ? detLine(
                "lp",
                "location-outline",
                "Loading Point",
                isCoordsName(t.loadingPointName) ? "Pinned location" : t.loadingPointName,
              )
            : null}
          {t.siteLandmark ? detLine("site", "business-outline", "Site", t.siteLandmark) : null}
          {docLine("sheet-view-slip", "document-text-outline", "Slip", "View Photo", "billPhoto")}
          {t.royaltyPhoto ? docLine("sheet-view-royalty", "ribbon-outline", "Royalty", "View", "royaltyPhoto") : null}
          {/* POD belongs to delivery — hidden until the load is approved. */}
          {t.status !== "draft" && t.status !== "cancelled"
            ? docLine("sheet-view-pod", "image-outline", "POD", "View", "podPhoto")
            : null}
        </View>
        <View style={styles.detBox}>
          {t.purchaseQuantity != null || t.purchaseRate != null
            ? amtLine("pur", "Purchase", t.purchaseQuantity ?? 0, t.purchaseRate ?? 0, pAmt)
            : null}
          {(() => {
            // Supplier + paid status (admin) — taps through to the ledger.
            const sup = isSupervisor || me?.role === "driver" ? null : tripSupplierInfo(t, loadingPoints, suppliers);
            if (!sup) return null;
            return (
              <Pressable
                key="sup"
                testID="sheet-supplier-row"
                onPress={() => fromSheet(() => router.push(`/supplier/${sup.supplierId}` as any))}
                style={({ pressed }) => [styles.detRow, { alignItems: "flex-start" }, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="storefront-outline" size={17} color={colors.muted} style={{ marginTop: 1 }} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={[styles.detLabel, { flex: 1 }]}>Supplier</Text>
                    <Text style={[styles.detValue, { flexShrink: 1 }]} numberOfLines={1}>{sup.name}</Text>
                    <Ionicons name="chevron-forward" size={15} color={colors.muted} />
                  </View>
                  <Text
                    testID="sheet-supplier-status"
                    style={[
                      styles.amtCalc,
                      { marginLeft: 0, fontWeight: "700", color: sup.tone === "paid" ? colors.success : sup.tone === "partial" ? colors.warningStrong : colors.muted },
                    ]}
                  >
                    {sup.status}
                  </Text>
                </View>
              </Pressable>
            );
          })()}
          {!isSupervisor &&
          (t.status !== "draft" || (Number(t.quantity) > 0 && Number(t.rate) > 0))
            ? amtLine("sale", "Sale", t.quantity, t.rate, t.amount, true)
            : null}
          {/* Expenses: hidden once loaded and zero. */}
          {sheetExp && !expTotal
            ? null
            : detLine(
                "exp",
                "wallet-outline",
                "Expenses",
                sheetExp ? `${money(expTotal)}${sheetExp.count ? ` · ${sheetExp.count}` : ""}` : "…",
              )}
          {km != null && km > 0
            ? detLine("km", "trail-sign-outline", "Distance", pill(`${km} km  ›`, "brand"), {
                testID: `trip-route-${t.id}`,
                onPress: () => fromSheet(() => setRouteInfo(t)),
              })
            : null}
        </View>
        {showProfit && sheetExp ? (
          <View
            style={[styles.profitBanner, profit < 0 && { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}
            testID="trip-sheet-net-profit"
          >
            <Ionicons
              name={profit < 0 ? "trending-down" : "trending-up"}
              size={20}
              color={profit < 0 ? colors.error : colors.success}
            />
            <Text style={[styles.profitLabel, { color: profit < 0 ? colors.error : colors.success }]}>
              {profit < 0 ? "Loss" : "Net Profit"}
            </Text>
            <Text style={[styles.profitValue, { color: profit < 0 ? colors.error : colors.success }]}>
              {profit < 0 ? "−" : ""}
              {money(Math.abs(profit))}
            </Text>
          </View>
        ) : null}
        {createdInfo(t) ? (
          <View style={styles.detCreatedRow}>
            <Ionicons name="calendar-outline" size={13} color={colors.muted} />
            <Text style={styles.detCreated} testID="trip-sheet-created" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {/^\d/.test(createdInfo(t)) ? `Created ${createdInfo(t)}` : `Created by ${createdInfo(t)}`}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  const buildRowActions = () => {
    const trip = rowSheet.trip;
    if (!trip) return [];
    const isDraft = trip.status === "draft";
    const isOwnDraft = isDraft && trip.createdByUserId === me?.id;
    const actions: any[] = [];

    if (!isDraft) {
      actions.push({
        key: "open",
        label: "View Ledger",
        ionicon: "book-outline",
        tone: "primary",
        testID: "trip-open-ledger",
        onPress: () => router.push(`/customer/${trip.customerId}`),
      });
    }

    if (isDraft && !isSupervisor) {
      // Admin/Super: Approve & Publish — the ONE primary action, full
      // width (labelled "Add Sale Details" until sale qty/rate exist).
      const hasSale = Number(trip.quantity) > 0 && Number(trip.rate) > 0;
      actions.push({
        key: "approve",
        label: hasSale ? "Approve" : "Add Sale",
        ionicon: "checkmark-circle-outline",
        tone: "primary",
        testID: "trip-approve",
        onPress: () => {
          // No sale yet → quick Add Sale sheet. Sale present → the full
          // Approve & Publish page so the draft is reviewed first.
          if (hasSale) router.push(`/add-trip?editId=${trip.id}`);
          else setSaleTrip(trip);
        },
      });
    }

    // Edit rules:
    // - Admin/Super: any trip
    // - Supervisor: only their own draft
    if (!isSupervisor || isOwnDraft) {
      actions.push({
        key: "edit",
        label: "Edit",
        ionicon: "create-outline",
        tone: "brand",
        testID: "trip-edit",
        onPress: () => router.push(isDraft ? `/add-trip?editId=${trip.id}&mode=edit` : `/add-trip?editId=${trip.id}`),
      });
    }

    // Delete shows for DRAFT trips only (client request) — approved trips
    // are deleted from the Customer Ledger / Assign Trip screens.
    if (isDraft && (!isSupervisor || isOwnDraft)) {
      actions.push({
        key: "delete",
        label: "Delete",
        ionicon: "trash-outline",
        tone: "danger",
        testID: "trip-delete",
        onPress: () => fromSheet(() => setConfirmDel({ open: true, trip })),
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
      {/* Main page → white header + dark title + 1px divider (detail
          pages keep the navy header). */}
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <View style={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" }}>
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
                    : tripTab === "non_gst"
                      ? "Your Non-GST trips"
                      : "Your approved trips"}
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.title} numberOfLines={1}>
                All Trips
              </Text>
            </>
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

        </View>
      </View>
      {/* "My Wallet" card removed from Trips (Sep 2026). The full
          wallet with the same styling now lives on the supervisor
          Home tab; the Trips list stays focused on drafts/approved
          trips only. */}

      <SectionList
        ref={listRef}
        onScrollToIndexFailed={() => {}}
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        // Only the navy header stays fixed — month bar, Drafts, tiles
        // and search scroll with the list (client request).
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.listHeader}>
      {/* Month bar + Drafts queue, then Total / Non-GST / GST tiles.
          Total = Non-GST + GST for the selected month. Tapping a tile
          shows only that category's loads for the month. */}
      <View style={styles.monthRow}>
        <View style={styles.monthBar}>
          <Pressable
            testID="trips-month-prev"
            onPress={() => shiftMonth(-1)}
            hitSlop={8}
            style={({ pressed }) => [styles.monthArrow, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="chevron-back" size={18} color={colors.brandPrimary} />
          </Pressable>
          <Pressable
            testID="trips-month-label"
            onPress={() => setFilterPicker("month")}
            hitSlop={{ top: 12, bottom: 12 }}
            style={({ pressed }) => [styles.monthLabelBtn, pressed && { opacity: 0.7 }]}
          >
            <Text
              style={[styles.monthLabelText, periodLabel.length > 12 && { fontSize: 14 }]}
              numberOfLines={1}
            >
              {periodLabel}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.muted} />
          </Pressable>
          <Pressable
            testID="trips-month-next"
            onPress={() => shiftMonth(1)}
            disabled={!hasRange && viewMonth >= CUR_MONTH()}
            hitSlop={8}
            style={({ pressed }) => [
              styles.monthArrow,
              !hasRange && viewMonth >= CUR_MONTH() && { opacity: 0.3 },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Ionicons name="chevron-forward" size={18} color={colors.brandPrimary} />
          </Pressable>
        </View>
        <Pressable
          testID="trips-tab-draft"
          accessibilityRole="button"
          accessibilityLabel={`Drafts${draftCount ? `, ${draftCount}` : ""}`}
          onPress={() => setTripTab(tripTab === "draft" ? "all" : "draft")}
          hitSlop={4}
          style={({ pressed }) => [
            styles.draftBtn,
            tripTab === "draft" && styles.draftBtnActive,
            pressed && { opacity: 0.8 },
          ]}
        >
          <Text style={[styles.draftBtnText, tripTab === "draft" && { color: colors.onBrandPrimary }]}>Drafts</Text>
          {draftCount > 0 ? (
            <View style={[styles.draftBadge, tripTab === "draft" && styles.draftBadgeActive]}>
              <Text style={styles.draftBadgeText}>{draftCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      {/* Segmented tabs — same control as the Customers page. */}
      <SegmentTabs
        testIDPrefix="trips-tab"
        value={tripTab}
        onChange={setTripTab}
        style={{ marginBottom: spacing.sm }}
        tabs={(
          [
            ["all", "All"],
            ["gst", "GST"],
            ["non_gst", "Non-GST"],
          ] as const
        ).map(([k, label]) => ({ key: k, label }))}
      />
      <View style={styles.searchWrap}>
        <View style={styles.searchRow}>
          <SearchBar
            testID="trips-search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search customer / DC / vehicle"
            // Single line — on narrow phones the long placeholder used
            // to wrap and its clipped second line showed up as faint
            // "…" dots under the search box (client report, Oct 2026).
            numberOfLines={1}
            // Cap system font scaling so an enlarged phone font can't
            // stretch the row past its parent (same rule as trip chips).
            maxFontSizeMultiplier={1.2}
            style={{ flex: 1, minWidth: 0 }}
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
            {hasRange ? (
              <FilterChip
                label={`Dates: ${filterFrom ? fmtDateStd(filterFrom) : "…"} → ${filterTo ? fmtDateStd(filterTo) : "…"}`}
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

      {tripTab !== "draft" ? (
        <View style={styles.sumStrip}>
          <Text style={styles.segSummary} testID="trips-tab-summary" numberOfLines={1}>
            <Text style={styles.sumAmt}>{tiles[tripTab].count}</Text>
            {narrowed ? ` of ${tiles[tripTab].total}` : ""} Load{(narrowed ? tiles[tripTab].total : tiles[tripTab].count) === 1 ? "" : "s"}
            <Text style={styles.sumSep}>{"  ·  "}</Text>
            <Text style={styles.sumAmt}>{money(tiles[tripTab].amount)}</Text>
          </Text>
          {missingLp > 0 && !isSupplier ? (
            <Pressable
              testID="trips-missing-lp"
              onPress={() => setLpOnly((v) => !v)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ selected: lpOnly }}
              style={({ pressed }) => [styles.sumWarnBtn, lpOnly && styles.sumWarnBtnOn, pressed && { opacity: 0.7 }]}
            >
              <Ionicons name={lpOnly ? "close-circle" : "alert-circle"} size={13} color={colors.warningStrong} />
              <Text style={styles.sumWarn} numberOfLines={1}>
                {missingLp} Missing LP
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.sumStrip}>
          <Text style={styles.segSummary} testID="trips-tab-summary" numberOfLines={1}>
            {draftCount} draft{draftCount === 1 ? "" : "s"} · all months
          </Text>
        </View>
      )}
      {tiles.invLoads > 0 && !narrowed && tripTab !== "draft" && tripTab !== "non_gst" ? (
        <Pressable
          testID="trips-invoice-loads-note"
          onPress={() => router.push("/invoices")}
          style={styles.invNote}
        >
          <Ionicons name="document-text-outline" size={16} color={colors.brandPrimary} />
          <Text style={styles.invNoteText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {`${tiles.invLoads} ${tiles.invLoads === 1 ? "load" : "loads"} on ${tiles.invCount} GST ${tiles.invCount === 1 ? "invoice" : "invoices"} · ${money(tiles.invAmt)}`}
          </Text>
          <Text style={styles.invNoteLink}>View</Text>
        </Pressable>
      ) : null}
          </View>
        }
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          // Room so the last trip can scroll clear of the floating button.
          paddingBottom: 144,
        }}
        ListEmptyComponent={
          // Skeleton until the first fetch answers — the "No trips yet"
          // copy renders only once the list is confirmed empty.
          !firstLoadDone ? (
            <ListSkeleton rows={4} />
          ) : (
          <View style={styles.empty}>
            <Ionicons name="car-outline" size={36} color={colors.muted} style={{ marginBottom: spacing.sm }} />
            <Text style={[styles.emptyTitle, { textAlign: "center" }]}>
              {tripTab === "draft"
                ? "No draft trips"
                : tripTab === "gst"
                  ? tiles.invLoads > 0
                    ? `No GST trips in ${periodLabel}`
                    : `No GST loads in ${periodLabel}`
                  : tripTab === "non_gst"
                    ? `No Non-GST loads in ${periodLabel}`
                    : tiles.invLoads > 0
                      ? `No trips in ${periodLabel}`
                      : `No loads in ${periodLabel}`}
            </Text>
            <Text style={styles.emptyText}>
              {tripTab === "draft"
                ? isSupervisor
                  ? "Add a new draft trip — it will appear here until your admin approves it."
                  : "Trips saved as drafts will show up here for approval."
                : query.trim()
                  ? "No trips match your search."
                  : narrowed
                    ? "No trips match your filters."
                    : "Try another month, or tap New Trip below."}
            </Text>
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
            // Date heading fades + collapses together with its last card.
            <NewTripHighlight active={false} quiet removing={loads === 1 && s.data[0]?.id === fadingId}>
            <View style={styles.sectionHeader} testID={`trips-section-${s.key}`}>
              <Text style={styles.sectionTitle} numberOfLines={1}>{s.title}</Text>
              <View style={styles.sectionPill}>
                <Text style={styles.sectionSub} numberOfLines={1}>
                  {tripTab === "draft"
                    ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}`
                    : isSupervisor
                      ? `${published} approved`
                      : `${published} ${published === 1 ? "load" : "loads"}${drafts > 0 ? ` · ${drafts} pending` : ""}`}
                </Text>
              </View>
              {!isSupervisor || supApproved ? (
                <Text style={styles.sectionTotal} numberOfLines={1}>
                  {money(s.total)}
                </Text>
              ) : null}
            </View>
            </NewTripHighlight>
          );
        }}
        renderItem={({ item }) => {
          const cust = customers.find((c) => c.id === item.customerId);
          const mat = materials.find((m) => m.id === item.materialId);
          const isDraft = item.status === "draft";
          // Supervisors only entered PURCHASE data; the sale side is
          // added by the Admin during approval. To keep supervisors
          // focused on what they logged (and to avoid exposing the
          // customer-facing sale price), we always show purchase data
          // for them — even after the trip has been published.
          // Admin draft that already has sale qty/rate → show the sale side.
          const draftHasSale =
            isDraft && !isSupervisor && Number(item.quantity) > 0 && Number(item.rate) > 0;
          const showPurchaseSide =
            (isDraft && !draftHasSale) ||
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
            <NewTripHighlight active={item.id === flashId} removing={item.id === fadingId}>
            <Pressable
              testID={`trip-row-${item.id}`}
              onPress={() => {
                if (Date.now() - photoClosedAt.current < 600) return;
                setRowSheet({ open: true, trip: item });
              }}
              style={({ pressed }) => [
                styles.card,
                // Left accent only when the load needs attention (draft
                // amber); approved loads stay plain so the accent means something.
                isDraft ? { borderLeftWidth: 4, borderLeftColor: colors.warning } : null,
                Platform.OS === "web" ? ({ outlineWidth: 0 } as any) : null,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={styles.cardRow}>
                <View style={styles.cardBody}>
                  <View style={styles.rowTop}>
                    <Text style={styles.custName} numberOfLines={1}>
                      {cust?.name || item.customerName || "Unknown"}
                    </Text>
                    {isDraft ? (
                      <View style={styles.draftChip} testID={`trip-draft-chip-${item.id}`}>
                        <View style={styles.draftChipDot} />
                        <Text style={styles.draftChipText} numberOfLines={1}>
                          {isSupervisor
                            ? "Pending approval"
                            : draftHasSale
                              ? "Ready to approve"
                              : "Needs sale details"}
                        </Text>
                      </View>
                    ) : (
                      <Text numberOfLines={1} style={styles.amount}>
                        {money(displayAmount)}
                      </Text>
                    )}
                  </View>
                  {/* Material · Qty 23.6 × ₹550 on one line. */}
                  <View style={styles.infoLine} testID={`trip-qty-line-${item.id}`}>
                    <Text style={{ flex: 1, minWidth: 0 }} numberOfLines={1}>
                      <Text style={[styles.compactMat, styles.compactMatName]}>
                        {mat?.name || item.materialName || "⚠ Fix material"}
                      </Text>
                      <Text style={styles.compactQty}>{"  ·  "}</Text>
                      <Text style={styles.compactQty}>
                        {(() => {
                          // Keep a 3rd decimal only when the stored qty has one.
                          const q = Number(displayQty || 0);
                          const dp = Math.abs(q * 100 - Math.round(q * 100)) < 1e-6 ? 2 : 3;
                          return `Qty ${parseFloat(q.toFixed(dp))} × ${money(Number(displayRate) || 0).replace(/\.00$/, "")}`;
                        })()}
                      </Text>
                      {isDraft ? (
                        <>
                          <Text style={styles.compactQty}>{" = "}</Text>
                          <Text style={styles.qtyTotal}>{money(displayAmount)}</Text>
                          <Text style={styles.compactQty}>{showPurchaseSide ? "  (Purchase)" : "  (Sale)"}</Text>
                        </>
                      ) : null}
                    </Text>
                  </View>
                  {(() => {
                    // Loading Point → Site always shown, side by side on one line.
                    const lpRaw =
                      item.loadingPointName ||
                      loadingPoints.find((l) => l.id === item.loadingPointId)?.name ||
                      "";
                    // Never print raw coordinates as a place name.
                    const lp = isCoordsName(lpRaw) ? "Pinned location" : lpRaw;
                    return (
                      <View style={styles.routeLine} testID={`trip-route-lines-${item.id}`}>
                        <Ionicons name="location" size={13} color={colors.brand} />
                        {lp ? (
                          <Text style={[styles.routeText, styles.routeFrom]} numberOfLines={1}>
                            {lp}
                          </Text>
                        ) : isSupplier ? null : (
                          <Text style={styles.lpChipText} numberOfLines={1} testID={`trip-lp-missing-${item.id}`}>
                            Loading point?
                          </Text>
                        )}
                        <Ionicons name="arrow-forward" size={12} color={colors.muted} style={styles.routeArrow} />
                        <Text
                          style={[styles.routeText, !item.siteLandmark && styles.routeMissing]}
                          numberOfLines={1}
                        >
                          {isCoordsName(item.siteLandmark)
                            ? "Pinned location"
                            : item.siteLandmark || "Site not set"}
                        </Text>
                      </View>
                    );
                  })()}
                  <View style={styles.footRow}>
                    <View style={styles.footPills}>
                      {item.dcNo ? (
                        <Text style={styles.metaPill} numberOfLines={1}>DC {formatDcNo(item.dcNo)}</Text>
                      ) : null}
                      {/* Vehicle no. lives in Trip Details; only transport
                          (Vehicle Owner) businesses keep it on the card. */}
                      {isVehicleOwner && (() => {
                        const vNum = vehicles.find((v) => v.id === item.vehicleId)?.number || item.vehicleNumber;
                        return vNum ? (
                          <View style={styles.vehPill}>
                            <MaterialCommunityIcons name="truck-outline" size={13} color={colors.brand} />
                            <Text style={styles.vehPillText} numberOfLines={1}>{vNum}</Text>
                          </View>
                        ) : null;
                      })()}
                      {(() => {
                        const raw =
                          item.invoicedInInvoiceNumber ||
                          (item.invoicedInInvoiceId ? invoiceNumberById[item.invoicedInInvoiceId] : "") ||
                          "";
                        if (!raw) return null;
                        const digits = raw.replace(/\D/g, "");
                        const short = digits ? String(parseInt(digits, 10)).padStart(3, "0") : raw;
                        return (
                          <Text style={styles.metaPill} numberOfLines={1} testID={`trip-invoice-no-${item.id}`}>
                            INV {short}
                          </Text>
                        );
                      })()}
                    </View>
                    {(() => {
                      const c = createdInfo(item);
                      const who =
                        drivers.find((d) => d.id === item.driverId)?.name ||
                        item.driverName ||
                        (c.includes(" · ") ? c.split(" · ")[0] : "");
                      const dt = item.createdAt ? new Date(item.createdAt) : null;
                      const time =
                        dt && !isNaN(dt.getTime())
                          ? fmtTime(dt)
                          : "";
                      return (
                        <View style={styles.footLeft} testID={`trip-created-${item.id}`}>
                          <Text style={styles.infoText} numberOfLines={1}>
                            {who || "—"}
                          </Text>
                          {time ? (
                            <>
                              <View style={styles.footSep} />
                              <Text style={styles.footTime} numberOfLines={1}>{time}</Text>
                            </>
                          ) : null}
                        </View>
                      );
                    })()}
                    <View style={styles.docIcons}>
                      {item.billPhoto ? (
                        <Pressable
                          testID={`trip-weigh-slip-${item.id}`}
                          onPress={() => setPhotoView(openTripPhotos(item, "billPhoto"))}
                          hitSlop={8}
                          style={({ pressed }) => [styles.docIcon, pressed && { opacity: 0.7 }]}
                          accessibilityLabel="View Slip"
                        >
                          <Ionicons name="document-text-outline" size={14} color={colors.brand} />
                        </Pressable>
                      ) : (
                        <View testID={`trip-miss-slip-${item.id}`} style={[styles.docIcon, styles.docIconMiss]}>
                          <Ionicons name="document-outline" size={14} color={colors.muted} />
                        </View>
                      )}
                      {item.royaltyPhoto ? (
                        <Pressable
                          testID={`trip-royalty-${item.id}`}
                          onPress={() => setPhotoView(openTripPhotos(item, "royaltyPhoto"))}
                          hitSlop={8}
                          style={({ pressed }) => [styles.docIcon, pressed && { opacity: 0.7 }]}
                          accessibilityLabel="View Royalty"
                        >
                          <Ionicons name="ribbon-outline" size={14} color={colors.brand} />
                        </Pressable>
                      ) : null}
                      {item.podPhoto ? (
                        <Pressable
                          testID={`trip-pod-${item.id}`}
                          onPress={() => setPhotoView(openTripPhotos(item, "podPhoto"))}
                          hitSlop={8}
                          style={({ pressed }) => [styles.docIcon, pressed && { opacity: 0.7 }]}
                          accessibilityLabel="View POD"
                        >
                          <Ionicons name="checkmark-done-outline" size={14} color={colors.success} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>
            </Pressable>
            </NewTripHighlight>
          );
        }}
      />

      {/* Floating "New Trip" — same booking flow as Home & Trip Overview. */}
      <PrimaryFab
        testID="trips-add-btn"
        label="New Trip"
        onTabs
        collapsed={fab.collapsed}
        onPress={() => {
          if (Date.now() - photoClosedAt.current < 600) return;
          router.push("/create-new-trip");
        }}
      />

      <QuickSaleSheet
        trip={saleTrip}
        customerName={saleTrip ? customers.find((c) => c.id === saleTrip.customerId)?.name : undefined}
        materialName={saleTrip ? materials.find((m) => m.id === saleTrip.materialId)?.name : undefined}
        onClose={() => setSaleTrip(null)}
        onEditFull={() => {
          const t = saleTrip;
          setSaleTrip(null);
          if (t) router.push(`/add-trip?editId=${t.id}`);
        }}
        onSave={async (qty, rate, approve, pod) => {
          const t = saleTrip;
          if (!t) return;
          // Approve needs the same required fields as the full form;
          // anything missing → finish it on the full form instead.
          const missing = !approve
            ? null
            : !t.customerId
              ? "customer"
              : !t.materialId
                ? "material"
                : !t.date
                  ? "date"
                  : !((t as any).siteLandmark || (t as any).siteLocation || (t as any).deliveryAddress)
                    ? "site location"
                    : null;
          if (missing) {
            toast.error(`Add ${missing} first`);
            setSaleTrip(null);
            router.push(`/add-trip?editId=${t.id}`);
            return;
          }
          const billType = customers.find((c) => c.id === t.customerId)?.customerType === "gst" ? "gst" : "non_gst";
          try {
            await updateTrip(t.id, {
              quantity: qty,
              rate,
              amount: +(qty * rate).toFixed(2),
              billType,
              ...podItemsPatch(pod),
              ...(approve
                ? { status: "published", approvedByUserId: me?.id || null, approvedAt: new Date().toISOString() }
                : {}),
            } as any);
            setSaleTrip(null);
            if (approve) {
              toast.success("Trip approved & published ✅");
              markNewTrip(t.id);
              router.push(`/customer/${t.customerId}` as any);
            } else {
              toast.success("Sale saved — trip stays in Drafts");
              load(true);
            }
          } catch (e: any) {
            toast.error(e?.message || "Couldn't save sale");
          }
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
              : money(rowSheet.trip.amount)
            : "Trip"
        }
        subtitle={
          rowSheet.trip
            ? `${customers.find((c) => c.id === rowSheet.trip!.customerId)?.name || "Customer"}  ${formatDate(rowSheet.trip.date)}`
            : undefined
        }
        actions={buildRowActions()}
        horizontal
        closeIcon
      >
        {rowSheet.trip ? renderTripDetails(rowSheet.trip) : null}
      </ActionSheet>

      <ConfirmPopup
        testID="trip-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title={
          confirmDel.trip?.status === "draft"
            ? "Delete this draft?"
            : "Delete this trip?"
        }
        subtitle={`You can tap Undo within 5 seconds to bring it back.${tripExpNote ? `\n${tripExpNote}` : ""}`}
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
            instant: true,
            onPress: async () => {
              if (!confirmDel.trip) return;
              const tid = confirmDel.trip.id;
              const wasDraft = confirmDel.trip.status === "draft";
              // Smooth fade-out first, then the row leaves the list.
              setFadingId(tid);
              await waitCardFadeOut();
              scheduleDelete(tid, () => deleteTrip(tid));
              setTrips((l) => l.filter((x) => x.id !== tid));
              setFadingId(null);
              toast.show(wasDraft ? "Draft deleted" : "Trip deleted", "info", {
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
        onClose={() => {
          // Ghost-tap guard: the tap that closes the preview must not
          // land on the card / header underneath and open another page.
          photoClosedAt.current = Date.now();
          setPhotoView(null);
        }}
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
            label: `Month: ${monthLabel(viewMonth)}`,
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
                ? `Dates: ${filterFrom ? fmtDateStd(filterFrom) : "…"} → ${filterTo ? fmtDateStd(filterTo) : "…"}`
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
        selectedId={filterCustomerId}
        onClose={() => setFilterPicker(null)}
        title="Filter by Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, badge: customerBadge(c), subtitle: c.phone || undefined }))}
        onSelect={(id) => {
          setFilterCustomerId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-customer"
      />
      <PickerModal
        visible={filterPicker === "material"}
        selectedId={filterMaterialId}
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
        selectedId={filterVehicleId}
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
        selectedId={filterDriverId}
        onClose={() => setFilterPicker(null)}
        title="Filter by Driver"
        options={drivers.map((d) => ({ id: d.id, label: d.name, subtitle: d.phone || undefined }))}
        onSelect={(id) => {
          setFilterDriverId(id);
          setFilterPicker(null);
        }}
        testID="picker-filter-driver"
      />
      <PickerModal
        visible={filterPicker === "month"}
        selectedId={viewMonth}
        onClose={() => setFilterPicker(null)}
        title="Filter by Month"
        options={monthOptions}
        onSelect={(id) => {
          setViewMonth(id);
          if (tripTab === "draft") setTripTab("all");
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




const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceHome },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: 6,
    gap: spacing.sm,
    // Main page → white header + dark title + 1px divider.
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.3,
  },
  subtitle: { fontSize: 12, fontWeight: "500", color: colors.muted, marginTop: 1 },
  greetText: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.1,
  },
  greetSub: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 2,
  },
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
  invNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
  },
  invNoteText: { flex: 1, fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  invNoteLink: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  searchWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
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
    fontSize: 12,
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
    fontSize: 12,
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
  listHeader: { marginHorizontal: -spacing.lg },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  monthBar: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    height: 40,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 4,
  },
  monthArrow: {
    width: 32,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md - 2,
  },
  monthLabelBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  monthLabelText: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  draftBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 40,
    gap: 6,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
  },
  draftBtnActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  draftBadge: {
    minWidth: 20,
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 9,
    backgroundColor: "#D97706",
    alignItems: "center",
    justifyContent: "center",
  },
  draftBadgeActive: { backgroundColor: "rgba(255,255,255,0.25)" },
  draftBadgeText: { fontSize: 11, fontWeight: "900", color: "#FFFFFF" },
  segRow: {
    flexDirection: "row",
    padding: 3,
    gap: 2,
    borderRadius: 10,
    backgroundColor: colors.surfaceTertiary,
    marginBottom: spacing.md,
    marginHorizontal: spacing.lg,
  },
  segBtn: {
    flex: 1,
    height: 40,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 4,
  },
  segBtnOn: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segText: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  segTextOn: { color: colors.brand, fontWeight: "600" },
  segBadge: {
    minWidth: 18,
    height: 16,
    paddingHorizontal: 5,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.border,
  },
  segBadgeOn: { backgroundColor: colors.brand },
  segBadgeText: { fontSize: 10, fontWeight: "700", color: colors.onSurfaceSecondary },
  segBadgeTextOn: { color: colors.onBrand },
  segSummary: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  draftBadgeCorner: { position: "absolute", top: -6, right: -6 },
  tileTextActive: { color: colors.onBrandPrimary },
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
    height: 44,
    // Shared input typography — matches Field/SelectRow/Picker search.
    fontSize: 16,
    color: colors.onSurface,
  },
  card: {
    ...listCard,
  },
  cardRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  truckAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  lpChip: {
    flexShrink: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.warningBg,
  },
  lpChipText: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: colors.warningStrong },
  footRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24, marginTop: 2 },
  // Pills give way first (vehicle no. truncates) so driver + time stay readable.
  footPills: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 },
  sumStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginHorizontal: spacing.lg + 2,
    marginBottom: spacing.xs,
    minHeight: 28,
  },
  sumWarnBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
    paddingHorizontal: 8,
    minHeight: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.warningBg,
  },
  sumWarnBtnOn: { borderWidth: 1, borderColor: colors.warningStrong },
  sumSep: { color: colors.border },
  sumAmt: { fontWeight: "800", color: colors.onSurface },
  sumWarn: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: colors.warningStrong },
  draftBtnText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  vehPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    flexShrink: 1,
    // Never squeezed below a readable "TS31T…" + truck icon.
    minWidth: 76,
  },
  vehPillText: { flexShrink: 1, fontSize: 12, fontWeight: "800", color: colors.brand, letterSpacing: 0.3 },
  infoLine: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 18 },
  lineIcon: { alignSelf: "flex-start", marginTop: 2 },
  routeLine: { flexDirection: "row", alignItems: "center", gap: 3, minHeight: 18 },
  // Both sides share the line and shrink equally (… only when needed).
  routeText: { flexShrink: 1, fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  routeArrow: { flexShrink: 0 },
  routeFrom: { flexShrink: 1 },
  routeMissing: { color: colors.muted, fontStyle: "italic", fontWeight: "500", paddingRight: 2 },
  infoText: { flexShrink: 1, minWidth: 40, fontSize: 12.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  footLeft: { flexGrow: 1, flexShrink: 0, maxWidth: "40%", flexDirection: "row", alignItems: "center", gap: 6 },
  footSep: { width: 1, height: 12, backgroundColor: colors.border },
  footTime: { flexShrink: 0, fontSize: 12, fontWeight: "600", color: colors.muted },
  draftChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
    backgroundColor: colors.warningBg,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  draftChipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.warning },
  draftChipText: { fontSize: 12.5, fontWeight: "700", color: colors.warningStrong },
  qtyTotal: { fontSize: 12.5, fontWeight: "800", color: colors.onSurface },
  draftPillRow: {
    marginBottom: 6,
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
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  compactLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 4,
  },
  compactMat: { flex: 1, minWidth: 0, fontSize: 12.5, color: colors.onSurfaceSecondary, fontWeight: "600" },
  compactMatName: { fontWeight: "700", color: colors.onSurface },
  compactQty: { fontFamily: monoFont, fontSize: 12, fontWeight: "600", color: colors.muted, marginTop: 1 },
  docIcons: { flexDirection: "row", gap: 6 },
  docIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  docIconMiss: { backgroundColor: colors.surfaceTertiary },
  detBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
    marginTop: 6,
    backgroundColor: colors.surface,
  },
  detRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    gap: 10,
    minHeight: 32,
  },
  detRowSale: {
    backgroundColor: colors.successBg,
    marginHorizontal: -spacing.md,
    paddingHorizontal: spacing.md,
  },
  detLabel: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  amtRow: { paddingVertical: 6, gap: 2 },
  amtTop: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 24 },
  amtCalc: { marginLeft: 27, fontSize: 12, fontWeight: "600", color: colors.muted, fontFamily: monoFont },
  detValWrap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8 },
  detValue: { fontSize: 13.5, fontWeight: "800", color: colors.onSurface, flexShrink: 1, textAlign: "right" },
  detPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: colors.brandTertiary,
    flexShrink: 1,
  },
  detPillErr: { backgroundColor: "#FEF2F2" },
  detPillText: { fontSize: 12.5, fontWeight: "800", color: colors.brand },
  profitBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#BBF7D0",
    backgroundColor: colors.successBg,
  },
  profitLabel: { flex: 1, fontSize: 15, fontWeight: "800" },
  profitValue: { fontFamily: monoFont, fontSize: 18, fontWeight: "900" },
  detCreatedRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  detCreated: { flex: 1, fontSize: 12, color: colors.muted },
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
    fontSize: 11,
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
    fontSize: 12,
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
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.xs,
    paddingTop: 10,
    paddingBottom: 6,
  },
  sectionTitle: {
    // Date never truncates — the count pill gives way instead.
    flexShrink: 0,
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  sectionPill: {
    flexShrink: 1,
    minWidth: 0,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  sectionSub: {
    fontSize: 10.5,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.2,
  },
  sectionTotal: {
    marginLeft: "auto",
    flexShrink: 0,
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.brand,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  custName: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: "800", color: colors.onSurface, letterSpacing: 0.1 },
  amount: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    flexShrink: 0,
    textAlign: "right",
  },
  rowMid: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  meta: { fontSize: 12, color: colors.muted },
  metaPill: {
    flexShrink: 0,
    fontSize: 11,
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
    fontSize: 12,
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
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
    opacity: 0.75,
    marginTop: 2,
  },
});
