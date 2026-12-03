import { useLoadingPopup } from "../src/globalLoading";
import { RequiredStar } from "../src/RequiredStar";
import { formatDateTime } from "../src/dateFormat";
/**
 * Driver Dashboard — the ONE screen a signed-in driver ever sees.
 *
 * Purpose:
 *   - Show the driver's own profile (name, phone, driver type, salary/
 *     rent, duty shift) so they can confirm the details their admin
 *     has on file.
 *   - Show today's + this month's totals (trips, KM, quantity).
 *   - Mark today's attendance (Present / Absent / Leave) in one tap.
 *   - Scroll their assigned trips list (newest first, published or
 *     draft) so they can see what's been logged against their name.
 *
 * Access:
 *   - Reached automatically after login when `user.role === "driver"`.
 *   - The AuthGate in `_layout.tsx` forces any other route back here,
 *     so drivers can never accidentally reach admin/supervisor screens.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "../src/safeArea";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AttendanceCard } from "../src/AttendanceCard";
import {
  formatDcNo,
  addBhatta,
  deleteBhatta,
  formatCurrency,
  formatDate,
  getDriver,
  getDriverBalance,
  getMyAdminScope,
  getUserById,
  isPublishedTrip,
  listBhattas,
  listDriverAttendance,
  listExpenses,
  listLoadingPoints,
  listTripsForDriver,
  listVehicles,
  pushSystemNotification,
  signOut,
  updateTrip,
} from "../src/store";
import { StartTripSheet, EndTripSheet } from "../src/TripFlowSheets";
import { TripStatusTimeline } from "../src/TripStatusTimeline";
import { TripPaidBadge } from "../src/TripPaidBadge";
import { tripRouteKm } from "../src/TripDistanceRow";
import { Field } from "../src/ui";
import { appAlert } from "../src/ActionPopup";
import { SiteSkyline } from "../src/SiteSkyline";
import { ActionSheet } from "../src/ActionSheet";
import { BhattaDueSummary } from "../src/BhattaDueSummary";
import { DateField } from "../src/DateField";
import { apiGetBusinessSettings } from "../src/api";
import { buildSalarySlipHTML, buildSalarySlipSummary, downloadPdf, shareToWhatsApp } from "../src/pdf";
import { fullResync, usePoll, useSyncedLoader } from "../src/sync";
import { ListSkeleton } from "../src/ListSkeleton";
import { useAuth } from "../src/auth";
import type { Attendance, Driver, DriverBhatta, Expense, LoadingPoint, Trip, Vehicle } from "../src/types";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { LanguageSheet } from "../src/LanguageSheet";
import { LANGS, useLang } from "../src/i18n";

const TE_MONTHS = ["జనవరి", "ఫిబ్రవరి", "మార్చి", "ఏప్రిల్", "మే", "జూన్", "జులై", "ఆగస్టు", "సెప్టెంబర్", "అక్టోబర్", "నవంబర్", "డిసెంబర్"];

/** Local YYYY-MM-DD (in device timezone) for today. Matches the format
 *  used by `setAttendance` — never call `toISOString().slice(0,10)`
 *  because that shifts by up to a day for users east of UTC. */
function todayKey(): string {  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Local-timezone YYYY-MM-DD for a trip — mirrors the same helper on
 *  Trip Overview so cards and buckets agree at day boundaries. */
function tripDateISO(t: Trip): string {
  const raw = (t.date || "").trim();
  if (!raw) return todayKey();
  const d = new Date(raw);
  if (isNaN(d.getTime())) return todayKey();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Bhatta helpers — copied verbatim from the admin's Allowances / Bhatta
 *  Details screen (driver/[id].tsx) so the driver's Bhatta tab renders
 *  the exact same design and grouping. */
function groupBhattasByDate(list: DriverBhatta[]) {
  const map = new Map<string, DriverBhatta[]>();
  for (const b of list) {
    const key = b.date || "unknown";
    const arr = map.get(key) || [];
    arr.push(b);
    map.set(key, arr);
  }
  return [...map.entries()]
    .map(([date, rows]) => ({
      date,
      rows: [...rows].sort((a, b) =>
        // Newest entry first — latest on top. DC numbers increase over
        // time, so within a day this also reads highest-DC first.
        (b.createdAt || "").localeCompare(a.createdAt || ""),
      ),
      total: rows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
      // Trip-linked loads for the day. Manual bhatta rows (no tripId)
      // are allowances, not deliveries, so they are excluded from the
      // "N loads" counter shown on each day group header.
      tripLoads: rows.filter((r) => !!r.tripId).length,
    }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

function bhattaLoadLabel(b: DriverBhatta): string {
  const base = b.tripLabel || (b.tripId ? "Trip load" : "Expenses entry");
  return b.vehicleNumber ? `${base}  ${b.vehicleNumber}` : base;
}


/** Dynamic date label shown as a pill on every card: TODAY / TOMORROW /
 *  N DAYS MORE / YESTERDAY. Older past dates show nothing. */
function tripDateLabel(t: Trip): string | null {
  const d = new Date(`${tripDateISO(t)}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return "TODAY";
  if (diff === 1) return "TOMORROW";
  if (diff === -1) return "YESTERDAY";
  if (diff > 1) return `${diff} DAYS MORE`;
  return null;
}

type FinTab = "attendance" | "bhatta" | "salary";

/** Whole-rupee amount — dashboard shows ₹11,667, never ₹11,667.00. */
function inr0(n: number): string {
  return `${n < 0 ? "-" : ""}₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;
}

export default function DriverDashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, refresh } = useAuth();

  const [driver, setDriver] = useState<Driver | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  // ASSIGNED LOADS tabs: New → Loading → In Review (3-tab automatic
  // flow). Approved/published trips leave the list entirely — the
  // driver has no action left on them.
  // null = auto-pick the first non-empty tab so the driver always lands
  // on the tab that needs action.
  const [loadsTab, setLoadsTab] = useState<
    "new" | "loading" | "review" | null
  >(null);
  const [businessName, setBusinessName] = useState("");
  const [businessLogo, setBusinessLogo] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  // View-only finance snapshot (salary / bhatta / attendance month
  // summary) — mirrors the numbers on the admin's driver profile.
  const [attendanceList, setAttendanceList] = useState<Attendance[]>([]);
  const [driverExpenses, setDriverExpenses] = useState<Expense[]>([]);
  const [bhattas, setBhattas] = useState<DriverBhatta[]>([]);
  const [loadingPoints, setLoadingPoints] = useState<LoadingPoint[]>([]);
  // Bhatta tab form state — mirrors the admin Allowances / Bhatta
  // Details screen exactly (amount + date + note, Save Bhatta).
  // Clearing / deleting entries stays an admin-only action.
  const [bhattaDate, setBhattaDate] = useState(todayKey());
  const [bhattaAmount, setBhattaAmount] = useState("");
  const [bhattaNote, setBhattaNote] = useState("");
  // Vehicle picked on the Save Expenses form (shown in the admin ping).
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [bhattaVehicleId, setBhattaVehicleId] = useState<string>("");
  const [vehPickerOpen, setVehPickerOpen] = useState(false);
  const [bhattaBusy, setBhattaBusy] = useState(false);
  useLoadingPopup(bhattaBusy, "Saving...");
  const [sheet, setSheet] = useState<FinTab | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const lang = useLang();
  // MY WALLET hero card (supervisor-style) — live driver advance
  // wallet snapshot: total advance received vs remaining balance.
  const [walletBal, setWalletBal] = useState({ total: 0, remaining: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Loading → End Trip bottom-sheet flow (same as Trip Overview).
  const [startTripTarget, setStartTripTarget] = useState<Trip | null>(null);
  const [endTripTarget, setEndTripTarget] = useState<Trip | null>(null);
  const [editLoadingTarget, setEditLoadingTarget] = useState<Trip | null>(null);

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    if (!user || !user.driverId) {
      // Somehow a driver signed in without a linked Driver record —
      // sign them back out and let the login screen re-authenticate.
      // This is a safety net; the Add Driver form guarantees the link.
      await signOut();
      await refresh();
      router.replace("/login");
      return;
    }
    const [d, ts, att, exps, bhs, lp] = await Promise.all([
      getDriver(user.driverId),
      listTripsForDriver(user.driverId),
      listDriverAttendance(user.driverId),
      listExpenses(),
      listBhattas(user.driverId),
      listLoadingPoints(),
    ]);
    setDriver(d);
    setTrips(ts);
    setAttendanceList(att);
    setDriverExpenses(exps.filter((e) => e.driverId === user.driverId));
    setBhattas(bhs);
    setLoadingPoints(lp);
    setVehicles(await listVehicles());
    setFirstLoadDone(true);
    // MY WALLET hero card numbers — same aggregator the admin's
    // Advances page uses, so the driver sees the exact same balance
    // their admin sees on the driver advance card.
    try {
      const bal = await getDriverBalance(user.driverId);
      // Show the EXACT remaining balance the Advance & Expense Ledger
      // computes — including negative values (driver spent more advance
      // than given). No clamping: both screens must always match.
      setWalletBal({
        total: bal.totalAdvance,
        remaining: bal.remaining,
      });
    } catch {
      setWalletBal({ total: 0, remaining: 0 });
    }
    // Company name for the header — online: the tenant's business
    // settings; offline: the admin's registered businessName from the
    // users cache. Falls back to a generic label so the header never
    // renders blank.
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      const fromSettings = (s.businessName || "").trim();
      if (fromSettings) {
        setBusinessName(fromSettings);
      } else if (user.createdBy) {
        const admin = await getUserById(user.createdBy);
        setBusinessName((admin?.businessName || "").trim());
      }
      // Company logo — same source the admin Home header uses. Falls
      // back to the bundled app icon when unset or when the URL fails
      // to load (handled by `logoFailed` in the render).
      setBusinessLogo(s.logo || null);
      setLogoFailed(false);
    } catch {
      // offline — try the users cache
      if (user.createdBy) {
        try {
          const admin = await getUserById(user.createdBy);
          setBusinessName((admin?.businessName || "").trim());
        } catch {
          /* keep blank — header hides it */
        }
      }
    }
    setLoading(false);
  }, [user, refresh, router]);

  useEffect(() => {
    load();
  }, [load]);
  // Re-run the loader whenever the sync bus fires (e.g. the admin just
  // assigned a trip on their device and this device's poll pulled it).
  useSyncedLoader(load);
  // Drivers never mount the (tabs) layout, which is where the global
  // sync poll normally lives — so the dashboard runs its own poll.
  // This is what makes a deleted / cancelled / newly assigned trip
  // appear or disappear here WITHOUT a manual refresh.
  usePoll(5000);

  // Delete a SAVED expenses entry (manual bhatta). Only expenses entries
  // can be deleted — trip rows from the Loading page are managed with
  // their trip. Opens an in-app confirmation modal (NOT Alert.alert —
  // on Android, Alert renders BEHIND the open Bhatta bottom sheet, so
  // the driver saw nothing happen; on web it's a complete no-op).
  const [expenseDeleteTarget, setExpenseDeleteTarget] =
    useState<DriverBhatta | null>(null);

  const onConfirmDeleteExpense = useCallback(async () => {
    const b = expenseDeleteTarget;
    if (!b) return;
    setExpenseDeleteTarget(null);
    try {
      await deleteBhatta(b.id);
      toast.success("Expense deleted.");
      await load();
    } catch (e: any) {
      toast.error(e?.message || "Could not delete expense.");
    }
  }, [expenseDeleteTarget, load, toast]);

  // Tab groups for ASSIGNED LOADS. Workflow: New → (Start Loading) →
  // Loading → (End Trip) → In Review (Submit → admin approval).
  // Approved/published trips drop off the driver's list entirely, and
  // cancelled trips are hidden too.
  const loadsGroups = useMemo(() => {
    const g: Record<"new" | "loading" | "review", Trip[]> = {
      new: [],
      loading: [],
      review: [],
    };
    for (const t of trips) {
      const st = t.status || "new";
      if (st === "new") g.new.push(t);
      else if (st === "loading") g.loading.push(t);
      else if (st === "completed" || st === "draft") g.review.push(t);
      // published (APPROVED) → hidden, no driver action remains.
    }
    return g;
  }, [trips]);

  // ONE ACTIVE LOAD PER DRIVER (client rule, Oct 2026): while any trip
  // sits in "loading", every other assigned load's Start Loading button
  // is locked. End Trip / Submit for Review stay enabled — those CLOSE
  // the active trip, which is exactly what unlocks the next load. The
  // backend enforces the same rule for driver actors (see server.py
  // _enforce_single_active_trip), so it holds across devices/refreshes.
  const activeLoadingTripId = useMemo(() => {
    const t = trips.find((x) => (x.status || "new") === "loading");
    return t?.id ?? null;
  }, [trips]);

  const activeLoadsTab: "new" | "loading" | "review" =
    loadsTab ??
    (loadsGroups.new.length
      ? "new"
      : loadsGroups.loading.length
        ? "loading"
        : loadsGroups.review.length
          ? "review"
          : "new");
  const visibleTrips = loadsGroups[activeLoadsTab];

  // AUTOMATIC TAB FLOW — watch trip status transitions (from this
  // device's actions AND from the sync poll pulling admin/other-device
  // changes) and jump straight to the tab that now needs attention:
  // a trip entering "loading" → Loading tab, entering completed/draft
  // → In Review tab. No manual tapping needed as the trip progresses.
  const prevStatusRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const prev = prevStatusRef.current;
    const next = new Map<string, string>();
    let jumpTo: "new" | "loading" | "review" | null = null;
    for (const t of trips) {
      const st = t.status || "new";
      next.set(t.id, st);
      const before = prev.get(t.id);
      if (!before || before === st) continue;
      if (st === "loading") jumpTo = "loading";
      else if (st === "completed" || st === "draft") jumpTo = "review";
      // → published: trip leaves the list; the fallback effect below
      // re-lands the driver on the next stage that has loads.
    }
    prevStatusRef.current = next;
    if (jumpTo) setLoadsTab(jumpTo);
  }, [trips]);

  // If the tab the driver is on just emptied out BECAUSE OF DATA
  // (e.g. its last trip was approved and left the list), fall back to
  // auto-pick so the screen always shows the stage that still has
  // work. A manual tap on an already-empty tab must NOT bounce — so
  // only reset when that group transitioned non-empty → empty.
  const prevGroupSizesRef = useRef<Record<
    "new" | "loading" | "review",
    number
  > | null>(null);
  useEffect(() => {
    const prev = prevGroupSizesRef.current;
    prevGroupSizesRef.current = {
      new: loadsGroups.new.length,
      loading: loadsGroups.loading.length,
      review: loadsGroups.review.length,
    };
    if (!loadsTab || !prev) return;
    if (prev[loadsTab] > 0 && loadsGroups[loadsTab].length === 0) {
      const remaining =
        loadsGroups.new.length +
        loadsGroups.loading.length +
        loadsGroups.review.length;
      if (remaining > 0) setLoadsTab(null);
    }
  }, [loadsGroups, loadsTab]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Pull the latest data from the server so the driver sees trips
      // their admin just added on another device. Any failure (offline)
      // silently falls back to the local cache.
      await fullResync();
    } catch {
      /* offline — keep cached view */
    }
    await load();
    setRefreshing(false);
  }, [load]);

  const onLogout = () => {
    appAlert("Logout?", "You'll need your phone and PIN to sign in again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Logout",
        style: "destructive",
        onPress: async () => {
          try {
            await signOut();
          } catch {
            /* noop */
          }
          await refresh();
          router.replace("/login");
        },
      },
    ]);
  };

  // ---------- Aggregations (today + this month) ----------
  const { todayTrips, monthTrips } =
    useMemo(() => {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth();
      const dayStart = new Date(y, m, now.getDate()).getTime();
      const dayEnd = dayStart + 86400000;
      const monthStart = new Date(y, m, 1).getTime();
      const monthEnd = new Date(y, m + 1, 1).getTime();
      let td = 0;
      let mt = 0;
      let mk = 0;
      let mq = 0;
      for (const t of trips) {
        if (!isPublishedTrip(t)) continue;
        const ts = new Date(t.date).getTime();
        if (isNaN(ts)) continue;
        if (ts >= dayStart && ts < dayEnd) td += 1;
        if (ts >= monthStart && ts < monthEnd) {
          mt += 1;
          if (typeof t.distanceKm === "number") mk += t.distanceKm;
          if (typeof t.quantity === "number") mq += t.quantity;
        }
      }
      // Per-day earnings preview for the driver — mirrors the same
      // math the admin sees on the Driver profile.
      let perDay = 0;
      if (driver) {
        if (driver.driverType === "rent") {
          perDay = driver.dailyRent || 0;
        } else if (
          driver.driverType === "salaried" &&
          typeof driver.monthlySalary === "number"
        ) {
        // Divisor must be the actual days in THIS month (÷30 for Sep,
        // ÷31 for Oct) — same math as the admin Salary Details sheet.
        // A hardcoded 30 here made the profile card show ₹767 while
        // every salary calculation used ₹742 (÷31) — the "salary
        // showing error" the client reported (Oct 2026).
        const divisor =
          driver.dutyType === "24h" ? 15 : new Date(y, m + 1, 0).getDate();
        perDay = Math.round(driver.monthlySalary / divisor);
        }
      }
      return {
        todayTrips: td,
        monthTrips: mt,
        totalEarnedPerDay: perDay,
      };
    }, [trips, driver]);

  // ---------- View-only salary / bhatta / attendance summary ----------
  // Same math as the admin's driver profile page (driver/[id].tsx) —
  // the driver SEES the numbers but cannot change anything here.
  const finance = useMemo(() => {
    const now = new Date();
    const mk = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    // Per-day rate — Day/Night ÷ days in month, 24h ÷ 15, rent = flat.
    let rate = 0;
    if (driver) {
      if (driver.driverType === "rent") rate = driver.dailyRent || 0;
      else if (typeof driver.monthlySalary === "number") {
        rate =
          driver.dutyType === "24h"
            ? driver.monthlySalary / 15
            : driver.monthlySalary / dim;
      }
    }
    let present = 0;
    let half = 0;
    let absent = 0;
    let payableDays = 0;
    for (const a of attendanceList) {
      if (!(a.date || "").startsWith(mk)) continue;
      if (a.status === "present") {
        present++;
        payableDays += 1;
      } else if (a.status === "half") {
        half++;
        payableDays += 0.5;
      } else if (a.status === "absent") absent++;
    }
    const earned = Math.round(payableDays * rate);
    const paid = driverExpenses
      .filter(
        (e) =>
          (e.category || "").toLowerCase() === "driver salary" &&
          (e.date || "").startsWith(mk),
      )
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const advance = driverExpenses
      .filter(
        (e) =>
          // Salary Advance only — Trip Advance is wallet money, not salary.
          (e.category || "").toLowerCase() === "salary advance" &&
          (e.date || "").startsWith(mk),
      )
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // Signed monthly balance — NO clamping. Positive = admin still owes
    // the driver this month; negative = paid/advanced more than earned
    // (adjusts from future earnings). Same formula + wording as the
    // admin's Salary Details sheet (Oct 2026 redesign).
    const balance = earned - paid - advance;
    const bhattaPending = bhattas
      .filter((b) => b.status !== "paid")
      .reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const bhattaThisMonth = bhattas
      .filter((b) => (b.date || "").startsWith(mk))
      .reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const monthLabel = now.toLocaleString("en-US", {
      month: "long",
      year: "numeric",
    });
    return {
      earned,
      paid,
      advance,
      balance,
      rate,
      monthLabel,
      present,
      half,
      absent,
      payableDays,
      bhattaPending,
      bhattaThisMonth,
    };
  }, [driver, attendanceList, driverExpenses, bhattas]);

  // ---------- Bhatta tab (admin "Allowances / Bhatta Details" design) —
  // identical grouping/summary math to driver/[id].tsx so both screens
  // show the same numbers in the same layout. ----------
  const pendingBhattas = useMemo(
    () => bhattas.filter((b) => (b.status || "pending") !== "paid"),
    [bhattas],
  );
  // Due summary cards — ONLY pending (due) amounts, split into
  // trip-linked loads vs manual expense entries; paid amounts are never
  // mixed in and deleted rows are already purged by the sync layer
  // (pending trip-bhattas also cascade-delete with their trip).
  // Same cards as the admin screen (Oct 2026 client request).
  const bhattaSummary = useMemo(() => {
    let tripCount = 0;
    let tripAmount = 0;
    let expenseAmount = 0;
    for (const b of pendingBhattas) {
      const amt = Number(b.amount) || 0;
      if (b.tripId) {
        tripCount += 1;
        tripAmount += amt;
      } else {
        expenseAmount += amt;
      }
    }
    return {
      tripCount,
      tripAmount,
      expenseAmount,
      totalDue: tripAmount + expenseAmount,
    };
  }, [pendingBhattas]);
  const paidBhattas = useMemo(
    () => bhattas.filter((b) => (b.status || "pending") === "paid"),
    [bhattas],
  );
  const bhattaDayStats = useMemo(() => {
    const rows = bhattas.filter((b) => b.date === bhattaDate);
    const total = rows.reduce((s, b) => s + (Number(b.amount) || 0), 0);
    const pending = rows
      .filter((b) => (b.status || "pending") !== "paid")
      .reduce((s, b) => s + (Number(b.amount) || 0), 0);
    // The LOADS counter must only reflect trip-linked bhattas — manual
    // allowance entries are not deliveries so they must never bump the
    // "N loads" / "N trips" count on the driver's own view.
    const tripLoads = rows.filter((b) => !!b.tripId).length;
    return {
      count: tripLoads,
      total,
      pending,
      paid: Math.max(0, total - pending),
    };
  }, [bhattas, bhattaDate]);
  const pendingBhattaDays = useMemo(
    () => groupBhattasByDate(pendingBhattas),
    [pendingBhattas],
  );
  const paidBhattaDays = useMemo(
    () => groupBhattasByDate(paidBhattas),
    [paidBhattas],
  );

  // ---------- Bhatta handlers — driver can ADD his own bhatta entry
  // (same flow as the admin screen); clearing / deleting stays
  // admin-only, so no other mutation handlers live here. ----------
  // Pre-select the vehicle of the driver's latest trip (still changeable).
  useEffect(() => {
    if (bhattaVehicleId || vehicles.length === 0) return;
    const latest = [...trips]
      .filter((t) => t.vehicleId && vehicles.some((v) => v.id === t.vehicleId))
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (latest?.vehicleId) setBhattaVehicleId(latest.vehicleId);
  }, [trips, vehicles, bhattaVehicleId]);

  const onAddBhatta = async () => {
    if (!user?.driverId || bhattaBusy) return;
    const amt = Number(bhattaAmount) || 0;
    if (amt <= 0) {
      toast.show("Enter bhatta amount", "error");
      return;
    }
    // Note is required so every manual bhatta entry carries its reason.
    if (!bhattaNote.trim()) {
      toast.show("Note is required", "error");
      return;
    }
    const veh = vehicles.find((v) => v.id === bhattaVehicleId);
    if (vehicles.length > 0 && !veh) {
      toast.show("Select vehicle", "error");
      return;
    }
    setBhattaBusy(true);
    try {
      const rec = await addBhatta({
        driverId: user.driverId,
        amount: amt,
        date: bhattaDate,
        note: bhattaNote,
        vehicleId: veh?.id ?? null,
        vehicleNumber: veh?.number,
      });
      // Admin ping — only after the expense is saved; stable id = one
      // notification per expense entry (never duplicated).
      try {
        const who = driver?.name || user.name || "Driver";
        await pushSystemNotification({
          id: `bhatta-${rec.id}`,
          kind: "driver_expense_added",
          title: `Driver expense: ${formatCurrency(amt)}`,
          body: `${who}  ${veh?.number || "No vehicle"}  ${formatDate(bhattaDate + "T00:00:00")}${bhattaNote.trim() ? `\n${bhattaNote.trim()}` : ""}`,
          href: `/driver/${user.driverId}?section=bhatta`,
          targetRole: "admin",
          excludeUserIds: [user.id],
        });
      } catch {
        /* best-effort — the expense itself is already saved */
      }
      setBhattaAmount("");
      setBhattaNote("");
      toast.show("Bhatta saved", "success");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not save bhatta", "error");
    } finally {
      setBhattaBusy(false);
    }
  };

  /** Completed trip → Draft (same workflow as Trip Overview). */
  const onMoveDraft = async (t: Trip) => {
    try {
      await updateTrip(t.id, { status: "draft" });
      toast.show("Trip saved & moved to Draft", "success");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not move to Draft", "error");
    }
  };

  if (loading || !user) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color={colors.brand} />
      </View>
    );
  }

  const displayName = driver?.name || user.name || "Driver";
  const initial = displayName.charAt(0).toUpperCase();
  // Payable-day target for the month bar (24h duty counts alternate days).
  const monthDays =
    driver?.dutyType === "24h"
      ? 15
      : new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const dutyLabel =
    driver?.dutyType === "24h"
      ? "24 Hours Duty"
      : driver?.dutyType === "night"
        ? "Night Duty"
        : "Day Duty";
  const dutyIcon =
    driver?.dutyType === "24h"
      ? "time-outline"
      : driver?.dutyType === "night"
        ? "moon-outline"
        : "sunny-outline";
  const slipMonth = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  })();
  const slipInput = (d: Driver) => ({
    driver: d,
    monthKey: slipMonth,
    attendance: attendanceList,
    paidThisMonth: finance.paid,
    advanceThisMonth: finance.advance,
    brandName: businessName || undefined,
  });
  const slipFile = (d: Driver) =>
    `Salary-Slip-${d.name.replace(/\s+/g, "_")}-${slipMonth}.pdf`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      {/* ------------- Header (brand + greeting + logout) ------------
          Mirrors the supervisor Home header: diagonal navy gradient,
          white-tile logo on the left, company name in bold white, the
          driver's name on the sub-line, and a pill Logout button. */}
      <LinearGradient
        colors={[colors.brand, colors.surfaceInverse]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: insets.top + spacing.md }]}
      >
        <View style={styles.headerRow}>
          {/* Company logo from the admin's Business Settings (plain
              image — no edit affordance on the driver page). Falls
              back to the company initial tile when no logo is set or the
              image fails to load. */}
          {businessLogo && !logoFailed ? (
            <Image
              source={{ uri: businessLogo }}
              style={styles.brandLogo}
              resizeMode="contain"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            // No business logo set — show the company initial in a
            // white tile instead of the generic app icon.
            <View style={[styles.brandLogo, styles.brandLogoFallback]} testID="driver-logo-fallback">
              <Text style={styles.brandLogoInitial}>
                {(businessName || "L").trim().charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            {businessName ? (
              <Text style={styles.headerCompany} numberOfLines={1}>
                {businessName}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
              <Ionicons name="person-outline" size={12} color="rgba(255,255,255,0.8)" />
              <Text style={[styles.headerName, { marginTop: 0 }]} numberOfLines={1}>
                {displayName}
              </Text>
            </View>
          </View>
          <Pressable
            testID="driver-profile-menu"
            onPress={() => setProfileMenuOpen(true)}
            style={({ pressed }) => [
              styles.profileMenuBtn,
              pressed && { opacity: 0.85 },
            ]}
            hitSlop={8}
            accessibilityLabel="Account"
          >
            <Text style={styles.profileMenuInitial}>{initial}</Text>
          </Pressable>
        </View>
      </LinearGradient>
      <ActionSheet
        testID="driver-profile-sheet"
        visible={profileMenuOpen}
        onClose={() => setProfileMenuOpen(false)}
        title={displayName}
        actions={[
          {
            key: "language",
            label: `Language · ${LANGS.find((l) => l.id === lang)?.label || "English"}`,
            ionicon: "language-outline",
            testID: "driver-language",
            onPress: () => {
              setProfileMenuOpen(false);
              setLangOpen(true);
            },
          },
          {
            key: "logout",
            label: "Logout",
            ionicon: "log-out-outline",
            tone: "danger" as const,
            testID: "driver-logout",
            onPress: onLogout,
          },
        ]}
      />

      <LanguageSheet visible={langOpen} onClose={() => setLangOpen(false)} />

      <KeyboardAwareScrollView bottomOffset={24}
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing["2xl"],
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
          />
        }
      >
        {/* ------------- Earnings hero -------------
            Name lives in the header only; this card leads with what the
            driver cares about most — what he has earned this month. */}
        <View style={styles.profileCard} testID="driver-profile-card">
          <View style={styles.heroTopRow}>
            <Text style={styles.monthSalaryLabel} numberOfLines={1}>
              {lang === "te" ? TE_MONTHS[new Date().getMonth()] : finance.monthLabel.split(" ")[0]} {driver?.driverType === "rent" ? "Rent" : "Salary"}
            </Text>
            <View style={[styles.dutyPill, { flexDirection: "row", alignItems: "center", gap: 4 }]}>
              <Ionicons name={dutyIcon} size={12} color={colors.onSurfaceSecondary} />
              <Text style={styles.dutyPillText}>
                {driver?.driverType === "rent" && typeof driver.dailyRent === "number" ? `Rent · ${inr0(driver.dailyRent)}/day` : dutyLabel}
              </Text>
            </View>
          </View>
          <View style={styles.monthSalaryRow} testID="driver-month-salary">
            <Text
              testID="driver-month-salary-amt"
              style={styles.monthSalaryAmt}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {finance.rate > 0 ? inr0(finance.earned) : "—"}
            </Text>
          </View>
          <Text style={styles.monthSalaryHint} numberOfLines={1}>
            {lang === "te"
              ? `సంపాదన · ${monthDays} రోజుల్లో ${Number.isInteger(finance.payableDays) ? finance.payableDays : finance.payableDays.toFixed(1)}`
              : `Earned · ${Number.isInteger(finance.payableDays) ? finance.payableDays : finance.payableDays.toFixed(1)} of ${monthDays} days`}
          </Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${Math.min(100, (finance.payableDays / monthDays) * 100)}%` }]} />
          </View>
          <View style={styles.heroSplit} testID="driver-hero-split">
            <View style={styles.heroSplitCell}>
              <Text style={styles.heroSplitLbl}>Paid</Text>
              <Text style={styles.heroSplitVal} numberOfLines={1}>{inr0(finance.paid)}</Text>
            </View>
            <View style={styles.heroSplitCell}>
              <Text style={styles.heroSplitLbl}>Advance</Text>
              <Text style={styles.heroSplitVal} numberOfLines={1}>{inr0(finance.advance)}</Text>
            </View>
            <View style={[styles.heroSplitCell, { alignItems: "flex-end" }]}>
              <Text style={styles.heroSplitLbl}>Balance</Text>
              <Text
                testID="driver-hero-balance"
                style={[styles.heroSplitVal, { color: finance.balance < 0 ? colors.danger : colors.success }]}
                numberOfLines={1}
              >
                {`${finance.balance < 0 ? "−" : ""}${inr0(Math.abs(finance.balance))}`}
              </Text>
            </View>
          </View>
          <Pressable testID="driver-view-salary" onPress={() => setSheet("salary")} hitSlop={6} style={styles.heroLink}>
            <Text style={styles.heroLinkText}>View Salary</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.brandPrimary} />
          </Pressable>
        </View>

        {/* ------------- Assigned trips (newest first) ------------- */}
        <View style={styles.tripsHeader}>
          <Text style={[styles.sectionLabel, { marginTop: 0, marginBottom: 0 }]}>ASSIGNED LOADS</Text>
          <Text style={styles.tripsMeta} testID="driver-trip-stats">
            <Text testID="driver-stat-today">{"Today"} {todayTrips}</Text>
            {"  ·  "}
            <Text testID="driver-stat-month">{"Month"} {monthTrips}</Text>
          </Text>
        </View>
        {/* Tabs: New → Loading → In Review. The active tab follows the
            trip flow automatically; the driver can also tap to peek at
            another stage. */}
        {firstLoadDone || trips.length > 0 ? (
          <View style={styles.loadsTabRow}>
            {(
              [
                ["new", "New"],
                ["loading", "Loading"],
                ["review", "In Review"],
              ] as const
            ).map(([key, label]) => {
              const count = loadsGroups[key].length;
              const active = activeLoadsTab === key;
              return (
                <Pressable
                  key={key}
                  testID={`loads-tab-${key}`}
                  onPress={() => setLoadsTab(key)}
                  style={[styles.loadsTab, active && styles.loadsTabActive]}
                >
                  <Text
                    style={[
                      styles.loadsTabText,
                      active && styles.loadsTabTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                    <View
                      style={[
                        styles.loadsTabCount,
                        active && styles.loadsTabCountActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.loadsTabCountText,
                          active && styles.loadsTabCountTextActive,
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {/* Skeleton while the first fetch runs — "No trips assigned"
            only appears once the load confirms an empty list. */}
        {!firstLoadDone && trips.length === 0 ? (
          <ListSkeleton rows={3} />
        ) : visibleTrips.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons
              name="checkmark-circle-outline"
              size={28}
              color={colors.muted}
            />
            <Text style={styles.emptyText}>
              {activeLoadsTab === "new"
                ? "No new loads"
                : activeLoadsTab === "loading"
                  ? "No trips loading right now."
                  : "No loads waiting for review."}
            </Text>
            {activeLoadsTab === "new" ? (
              <Text style={styles.emptySub}>Loads assigned by your admin will appear here.</Text>
            ) : null}
          </View>
        ) : (
          visibleTrips.map((t) => {
            const st = (t.status || "new") as string;
            const dayLabel = tripDateLabel(t);
            const needsLoading = st === "new" || st === "loading";
            // A load whose trip date has already passed and still isn't
            // loaded is PENDING — surfaced with an orange pill so the
            // driver knows it's overdue.
            const isPending =
              needsLoading && tripDateISO(t) < todayKey();
            return (
              <View
                key={t.id}
                style={styles.tripCard}
                testID={`driver-trip-${t.id}`}
              >
                {/* Header: customer + date pill + DC badge + status — same
                    look as the Trip Overview New cards. */}
                <View style={styles.tripHeaderRow}>
                  <Text style={styles.tripCustomer} numberOfLines={1}>
                    {t.customerName || "-"}
                  </Text>
                  <View style={styles.tripBadgeRow}>
                    {dayLabel ? (
                      <View style={styles.tripDatePill}>
                        <Text style={styles.tripDatePillText}>{dayLabel}</Text>
                      </View>
                    ) : null}
                    {/* Loading stage: tab + timeline already say it —
                        the status pill only shows when it adds info. */}
                    {!isPending ? null : (
                    <View
                      style={[
                        styles.tripStatusPill,
                        {
                          backgroundColor: isPending
                            ? colors.warning
                            : st === "draft"
                              ? "#EA580C"
                              : st === "completed" || st === "published"
                                ? "#16A34A"
                                : st === "loading"
                                  ? "#D97706"
                                  : "#2563EB",
                        },
                      ]}
                    >
                      <Text style={styles.tripStatusPillText}>
                        {isPending
                          ? "PENDING"
                          : st === "draft"
                            ? "IN REVIEW"
                            : st === "completed"
                              ? "COMPLETED"
                              : st === "published"
                                ? "APPROVED"
                                : st === "loading"
                                  ? "LOADING"
                                  : "NEW"}
                      </Text>
                    </View>
                    )}
                  </View>
                </View>
                <Text style={styles.tripSub} numberOfLines={1}>
                  {formatDate(tripDateISO(t))}
                  {t.dcNo ? `  ·  DC ${formatDcNo(t.dcNo)}` : ""}
                </Text>
                {/* Assigned → Loading → Delivered → Approved progress —
                    driver-facing wording (never shows the admin "Draft"
                    concept). */}
                <TripStatusTimeline
                  status={t.status}
                  testID={`driver-trip-timeline-${t.id}`}
                  variant="driver"
                />
                {/* "Supplier Paid ✓  payee  date" — only for trips
                    whose purchase was paid via the Pay Now QR flow. */}
                <TripPaidBadge trip={t} testID={`driver-trip-paid-badge-${t.id}`} />
                {/* Compact body (Nov 2026): material · vehicle, route,
                    Qty × Rate = Cost — 3 lines instead of 6. */}
                <View style={styles.tripRow}>
                  <Ionicons name="cube-outline" size={14} color={colors.muted} />
                  <Text style={styles.tripText} numberOfLines={1} testID={`driver-trip-vehicle-lp-${t.id}`}>
                    {t.materialName || "-"}
                    {t.vehicleNumber ? (
                      <Text style={styles.tripTextMuted}>{`  ·  ${t.vehicleNumber}`}</Text>
                    ) : null}
                  </Text>
                </View>
                {(() => {
                  const site = (t.deliveryPlaceName ||
                      t.siteLocation ||
                      t.siteLandmark ||
                      (t.deliveryAddress || "").split(",")[0] ||
                      "");
                  const from = t.loadingPointName || "";
                  const km = tripRouteKm(t, loadingPoints);
                  if (!from && !site) return null;
                  return (
                    <View style={styles.tripRow} testID={`driver-trip-distance-${t.id}`}>
                      <Ionicons name="location-outline" size={14} color={colors.muted} />
                      <Text style={styles.tripText} numberOfLines={2}>
                        {from ? from : <Text style={styles.tripTextMuted}>Loading point</Text>}
                        <Text style={styles.tripTextMuted}>{"  →  "}</Text>
                        {site ? site : <Text style={styles.tripTextMuted}>Site pending</Text>}
                      </Text>
                      {km != null ? (
                        <Text style={[styles.tripTextMuted, styles.tripKm]}>{`${km.toFixed(1)} km`}</Text>
                      ) : null}
                    </View>
                  );
                })()}
                {t.purchaseQuantity != null && t.purchaseRate != null ? (
                  <View style={styles.tripRow} testID={`driver-trip-qty-strip-${t.id}`}>
                    <Ionicons name="scale-outline" size={14} color={colors.muted} />
                    <Text style={styles.tripText} numberOfLines={1}>
                      <Text style={styles.tripTextMuted}>
                        {`Qty ${+Number(t.purchaseQuantity).toFixed(3)} × ${formatCurrency(Number(t.purchaseRate)).replace(/\.00$/, "")} = `}
                      </Text>
                      <Text style={styles.tripCost}>
                        {formatCurrency(Number(t.purchaseQuantity) * Number(t.purchaseRate)).replace(/\.00$/, "")}
                      </Text>
                    </Text>
                  </View>
                ) : null}
                {/* Footer: who assigned (left) + review status chip (right). */}
                {t.assignedByName || st === "draft" ? (
                  <View style={styles.tripFooter}>
                    <Text style={styles.tripDriverText} numberOfLines={1}>
                      {t.assignedByName ? `By ${t.assignedByName}` : ""}
                    </Text>
                    {st === "draft" ? (
                      <View style={styles.reviewChip} testID={`driver-trip-review-note-${t.id}`}>
                        <Ionicons name="time-outline" size={12} color={colors.warningStrong} />
                        <Text style={styles.reviewChipText}>Awaiting admin approval</Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
                {/* Trip flow actions. New → Start Loading (opens the
                    Start Trip sheet); On Trip → End Trip (opens the End
                    Trip sheet); COMPLETED → Submit for Review (moves the
                    trip into admin review); trips already IN REVIEW show
                    a read-only note; APPROVED shows nothing. */}
                {needsLoading || st === "completed" ? (
                  <View style={styles.tripActionRow}>
                    {st === "completed" ? (
                      <Pressable
                        testID={`driver-trip-move-draft-${t.id}`}
                        onPress={() => onMoveDraft(t)}
                        style={({ pressed }) => [
                          styles.tripLoadingBtn,
                          { backgroundColor: "#16A34A" },
                          pressed && { opacity: 0.9 },
                        ]}
                      >
                        <Ionicons
                          name="checkmark-done"
                          size={15}
                          color="#FFFFFF"
                        />
                        <Text style={styles.tripLoadingBtnText}>
                          Submit for Review
                        </Text>
                      </Pressable>
                    ) : (
                      (() => {
                        // Start Loading locks while another load is in
                        // "loading". The button STAYS tappable so the
                        // driver gets the explaining toast instead of a
                        // dead control.
                        const startLocked =
                          st === "new" && activeLoadingTripId !== null;
                        return (
                          <>
                          {st === "loading" ? (
                            <Pressable
                              testID={`driver-trip-edit-loading-${t.id}`}
                              onPress={() => setEditLoadingTarget(t)}
                              style={({ pressed }) => [
                                styles.tripLoadingBtn,
                                styles.tripEditBtn,
                                pressed && { opacity: 0.85 },
                              ]}
                            >
                              <Ionicons name="create-outline" size={15} color={colors.brand} />
                              <Text
                                style={[styles.tripLoadingBtnText, { color: colors.brand, flexShrink: 1 }]}
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                minimumFontScale={0.8}
                              >
                                Edit Loading
                              </Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            testID={`driver-trip-loading-${t.id}`}
                            onPress={() => {
                              if (st === "loading") {
                                setEndTripTarget(t);
                                return;
                              }
                              if (startLocked) {
                                toast.error(
                                  "Please complete your current trip before starting the next load.",
                                );
                                return;
                              }
                              setStartTripTarget(t);
                            }}
                            style={({ pressed }) => [
                              styles.tripLoadingBtn,
                              st === "loading" && styles.tripActionHalf,
                              startLocked && styles.tripLoadingBtnLocked,
                              pressed && { opacity: 0.9 },
                            ]}
                          >
                            <Ionicons
                              name={
                                st === "loading"
                                  ? "stop-circle-outline"
                                  : startLocked
                                    ? "lock-closed-outline"
                                    : "arrow-forward"
                              }
                              size={15}
                              color="#FFFFFF"
                            />
                            <Text style={styles.tripLoadingBtnText} numberOfLines={1}>
                              {st === "loading" ? "End Trip" : "Start Loading"}
                            </Text>
                          </Pressable>
                          </>
                        );
                      })()
                    )}
                  </View>
                ) : null}
              </View>
            );
          })
        )}

        {/* ---------- Quick actions: Attendance / Bhatta / Wallet ----------
            Salary lives on the hero card ("View Salary"); Wallet opens the
            shared driver advance ledger. */}
        <Text style={[styles.sectionLabel, { marginTop: spacing.lg }]}>QUICK ACTIONS</Text>
        <View style={styles.actionRow}>
          {(
            [
              ["attendance", "Attendance", "calendar-outline"],
              ["bhatta", "Bhatta", "cash-outline"],
            ] as [FinTab, string, any][]
          ).map(([k, label, icon]) => (
            <Pressable
              key={k}
              testID={`driver-open-${k}`}
              onPress={() => setSheet(k)}
              style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.9 }]}
            >
              <View style={styles.actionIcon}>
                <Ionicons name={icon} size={18} color={colors.brand} />
              </View>
              <Text style={styles.actionLabel}>{label}</Text>
            </Pressable>
          ))}
          <Pressable
            testID="driver-home-wallet"
            onPress={() => router.push(`/supervisor-balance/${user.driverId}?type=driver` as any)}
            style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.9 }]}
          >
            <View style={styles.actionIcon}>
              <Ionicons name="wallet-outline" size={18} color={colors.brand} />
            </View>
            <Text style={styles.actionLabel}>Wallet</Text>
            <Text style={[styles.actionSub, walletBal.remaining < 0 && { color: colors.danger }]} numberOfLines={1}>
              {inr0(walletBal.remaining)}
            </Text>
          </Pressable>
        </View>

        <DashSheet
          visible={sheet === "attendance"}
          title="Attendance Details"
          onClose={() => setSheet(null)}
        >
          <AttendanceCard
            driverId={user.driverId!}
            attendance={attendanceList}
            readOnly
            plain
          />
        </DashSheet>

        <DashSheet
          visible={sheet === "bhatta"}
          title="Bhatta and Expenses"
          onClose={() => setSheet(null)}
        >
            {/* Same design as Admin → Allowances / Bhatta Details
                (driver/[id].tsx) — identical layout, summary lines,
                entry form, grouping and status pills. The driver can
                add his own bhatta; clearing / deleting stays with the
                admin. */}
            <View>
              <BhattaDueSummary
                tripCount={bhattaSummary.tripCount}
                tripAmount={bhattaSummary.tripAmount}
                expenseAmount={bhattaSummary.expenseAmount}
                totalDue={bhattaSummary.totalDue}
                dayLabel={formatDate(bhattaDate + "T00:00:00")}
                day={bhattaDayStats}
              />

              {/* Entry row — amount + date + save. Same inputs as the
                  admin screen so the driver logs an allowance himself. */}
              <View style={styles.bhattaEntryRow}>
                <View style={{ flex: 1 }}>
                  <Field
                    testID="driver-bhatta-amount"
                    label="Amount (₹)"
                    placeholder="Enter Amount"
                    value={bhattaAmount}
                    onChangeText={(v) => setBhattaAmount(v.replace(/[^\d.]/g, ""))}
                    keyboardType="decimal-pad"
                    mono
                  />
                </View>
                <View style={{ width: spacing.sm }} />
                <View style={{ flex: 1 }}>
                  <DateField
                    testID="driver-bhatta-date"
                    label="Date"
                    value={(() => {
                      // DateField works in DD-MM-YYYY; bhattaDate is YYYY-MM-DD.
                      const m = bhattaDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                      return m ? `${m[3]}-${m[2]}-${m[1]}` : bhattaDate;
                    })()}
                    onChange={(dmy) => {
                      const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
                      if (m) {
                        setBhattaDate(
                          `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`,
                        );
                      }
                    }}
                  />
                </View>
              </View>
              <Field
                testID="driver-bhatta-note"
                label="Note"
                placeholder="Note write"
                value={bhattaNote}
                onChangeText={setBhattaNote}
              />
              {vehicles.length > 0 ? (
                <>
                  <Text style={styles.bhattaVehLabel}>Vehicle<RequiredStar /></Text>
                  <Pressable
                    testID="driver-bhatta-vehicle-select"
                    onPress={() => setVehPickerOpen(true)}
                    style={({ pressed }) => [styles.bhattaVehSelect, pressed && { opacity: 0.85 }]}
                  >
                    <Ionicons name="bus-outline" size={18} color={colors.onSurfaceSecondary} />
                    <Text
                      style={[styles.bhattaVehSelectText, !bhattaVehicleId && { color: colors.muted, fontWeight: "500" }]}
                      numberOfLines={1}
                    >
                      {vehicles.find((v) => v.id === bhattaVehicleId)?.number || "Select Vehicle"}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={colors.muted} />
                  </Pressable>
                  <ActionSheet
                    testID="driver-bhatta-vehicle-sheet"
                    visible={vehPickerOpen}
                    onClose={() => setVehPickerOpen(false)}
                    title="Select Vehicle"
                    actions={vehicles.map((v) => ({
                      key: v.id,
                      label: v.number,
                      ionicon: v.id === bhattaVehicleId ? "checkmark-circle" : "bus-outline",
                      tone: v.id === bhattaVehicleId ? ("brand" as const) : ("default" as const),
                      testID: `driver-bhatta-vehicle-${v.id}`,
                      onPress: () => setBhattaVehicleId(v.id),
                    }))}
                  />
                </>
              ) : null}
              <Pressable
                testID="driver-bhatta-save"
                onPress={onAddBhatta}
                disabled={bhattaBusy}
                style={({ pressed }) => [
                  styles.bhattaSaveBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="add-circle" size={16} color="#FFFFFF" />
                <Text style={styles.bhattaSaveText}>
                  {"Save Expenses"}
                </Text>
              </Pressable>

              {/* Pending — grouped by date, every load stays a separate row */}
              {pendingBhattas.length > 0 ? (
                <Text style={[styles.bhattaGroup, { color: "#B45309" }]}>
                  PENDING BHATTA ({pendingBhattas.length})
                </Text>
              ) : null}
              {pendingBhattaDays.map((day) => (
                <View
                  key={day.date}
                  style={styles.bhattaDayGroup}
                  testID={`driver-bhatta-day-pending-${day.date}`}
                >
                  <View style={styles.bhattaDayHead}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.bhattaDayTitle} numberOfLines={1}>
                        {formatDate(day.date + "T00:00:00")}
                        {day.tripLoads > 0
                          ? `  ${day.tripLoads} ${day.tripLoads === 1 ? "load" : "loads"}`
                          : ""}
                      </Text>
                      <Text style={styles.bhattaDayTotal}>
                        Total amount {formatCurrency(day.total)}
                      </Text>
                    </View>
                  </View>
                  {day.rows.map((b) => (
                    <View
                      key={b.id}
                      style={styles.bhattaRow}
                      testID={`driver-bhatta-row-${b.id}`}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.bhattaLoad} numberOfLines={1}>
                          {bhattaLoadLabel(b)}
                        </Text>
                        <Text style={styles.bhattaAmt}>
                          {formatCurrency(b.amount)}
                        </Text>
                        {b.note ? (
                          <Text style={styles.bhattaNote} numberOfLines={1}>
                            {b.note}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.bhattaPendingPill}>
                        <Text style={styles.bhattaPendingPillText}>
                          PENDING
                        </Text>
                      </View>
                      {/* Delete — only on saved expenses entries (never
                          on Loading/trip rows), always with an in-app
                          confirmation modal. */}
                      {!b.tripId ? (
                        <Pressable
                          testID={`bhatta-del-${b.id}`}
                          onPress={() => setExpenseDeleteTarget(b)}
                          hitSlop={10}
                          style={({ pressed }) => [
                            styles.bhattaDelBtn,
                            pressed && { opacity: 0.7 },
                          ]}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color="#B91C1C"
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                </View>
              ))}

              {/* Paid — date-wise history with paid timestamp, load rows kept */}
              {paidBhattas.length > 0 ? (
                <Text style={[styles.bhattaGroup, { color: colors.success }]}>
                  PAID / CLEARED BHATTA ({paidBhattas.length})
                </Text>
              ) : null}
              {paidBhattaDays.map((day) => (
                <View
                  key={day.date}
                  style={styles.bhattaDayGroup}
                  testID={`driver-bhatta-day-paid-${day.date}`}
                >
                  <View style={styles.bhattaDayHead}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.bhattaDayTitle} numberOfLines={1}>
                        {formatDate(day.date + "T00:00:00")}
                        {day.tripLoads > 0
                          ? `  ${day.tripLoads} ${day.tripLoads === 1 ? "load" : "loads"}`
                          : ""}
                      </Text>
                      <Text style={styles.bhattaDayTotal}>
                        Total amount {formatCurrency(day.total)}
                      </Text>
                    </View>
                  </View>
                  {day.rows.map((b) => (
                    <View
                      key={b.id}
                      style={[styles.bhattaRow, styles.bhattaRowPaid]}
                      testID={`driver-bhatta-row-${b.id}`}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.bhattaLoad} numberOfLines={1}>
                          {bhattaLoadLabel(b)}
                        </Text>
                        <Text style={styles.bhattaAmt}>
                          {formatCurrency(b.amount)}
                        </Text>
                        {b.note ? (
                          <Text style={styles.bhattaNote} numberOfLines={1}>
                            {b.note}
                          </Text>
                        ) : null}
                        <Text style={styles.bhattaPaidAt}>
                          Paid{" "}
                          {b.paidAt
                            ? formatDateTime(b.paidAt)
                            : ""}
                        </Text>
                      </View>
                      <View style={styles.bhattaPaidPill}>
                        <Text style={styles.bhattaPaidPillText}>PAID</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ))}

              {bhattas.length === 0 ? (
                <Text style={styles.bhattaEmpty}>No bhatta entries yet</Text>
              ) : null}
            </View>
        </DashSheet>

        <DashSheet
          visible={sheet === "salary"}
          title="Salary"
          onClose={() => setSheet(null)}
        >
          <View>
            {/* Attendance mini summary */}
            <View style={styles.attMini}>
              <View style={styles.attMiniCell}>
                <Text style={[styles.attMiniValue, { color: colors.success }]}>
                  {finance.present}
                </Text>
                <Text style={styles.attMiniLabel}>PRESENT</Text>
              </View>
              <View style={styles.attMiniCell}>
                <Text style={[styles.attMiniValue, { color: "#B45309" }]}>
                  {finance.half}
                </Text>
                <Text style={styles.attMiniLabel}>HALF</Text>
              </View>
              <View style={styles.attMiniCell}>
                <Text style={[styles.attMiniValue, { color: colors.error }]}>
                  {finance.absent}
                </Text>
                <Text style={styles.attMiniLabel}>ABSENT</Text>
              </View>
              <View style={styles.attMiniCell}>
                <Text style={styles.attMiniValue}>
                  {finance.payableDays % 1 === 0
                    ? finance.payableDays
                    : finance.payableDays.toFixed(1)}
                </Text>
                <Text style={styles.attMiniLabel}>PAYABLE</Text>
              </View>
            </View>
            {/* ---- This month breakdown ----
                Same receipt-style layout + signed balance as the
                admin's Salary Details sheet (Oct 2026 redesign):
                  Earned − Paid − Advance = Balance
                The old 2×2 grid + "Advance Wallet" card (which showed
                a confusing clamped ₹0.00) are gone. */}
            <View style={styles.breakdownCard}>
              <View style={styles.breakdownHeader}>
                <Text style={styles.breakdownTitle}>This month</Text>
                <Text style={styles.breakdownSub}>{finance.monthLabel}</Text>
              </View>

              <View style={styles.breakdownRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.breakdownLabel}>Earned</Text>
                  <Text style={styles.breakdownHint}>
                    {finance.payableDays % 1 === 0
                      ? finance.payableDays
                      : finance.payableDays.toFixed(1)}{" "}
                    payable day
                    {finance.payableDays === 1 ? "" : "s"}
                    {finance.rate > 0
                      ? ` × ${formatCurrency(finance.rate)}`
                      : ""}
                  </Text>
                </View>
                <Text
                  testID="driver-sheet-earned"
                  style={[styles.breakdownAmt, { color: colors.brandPrimary }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
                >
                  +{formatCurrency(finance.earned)}
                </Text>
              </View>

              <View style={styles.breakdownRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.breakdownLabel}>Paid</Text>
                  <Text style={styles.breakdownHint}>Salary payments</Text>
                </View>
                <Text
                  testID="driver-sheet-paid"
                  style={[styles.breakdownAmt, { color: colors.success }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
                >
                  −{formatCurrency(finance.paid)}
                </Text>
              </View>

              <View style={[styles.breakdownRow, styles.breakdownRowLast]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.breakdownLabel}>Advance</Text>
                  <Text style={styles.breakdownHint}>
                    Given during this month
                  </Text>
                </View>
                <Text
                  testID="driver-sheet-advance"
                  style={[styles.breakdownAmt, { color: "#B45309" }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
                >
                  −{formatCurrency(finance.advance)}
                </Text>
              </View>

              <View style={styles.breakdownDivider} />

              <View style={styles.breakdownRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.breakdownTotalLabel}>
                    Balance for this month
                  </Text>
                  <Text style={styles.breakdownHint}>
                    {finance.balance > 0
                      ? "Admin still owes you this much"
                      : finance.balance < 0
                        ? "Paid more than earned — adjusts from future earnings"
                        : "All settled for this month"}
                  </Text>
                </View>
                <Text
                  testID="driver-sheet-balance"
                  style={[
                    styles.breakdownTotalAmt,
                    {
                      color:
                        finance.balance > 0
                          ? colors.error
                          : finance.balance < 0
                            ? "#B45309"
                            : colors.success,
                    },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {`${finance.balance < 0 ? "−" : ""}${formatCurrency(Math.abs(finance.balance))}`}
                </Text>
              </View>
            </View>
            {/* Salary slip — same PDF the admin shares from the driver profile. */}
            <View style={styles.slipActions}>
              <Pressable
                testID="driver-slip-download"
                onPress={async () => {
                  if (!driver) return;
                  try {
                    await downloadPdf(buildSalarySlipHTML(slipInput(driver)), slipFile(driver));
                  } catch (e: any) {
                    toast.show(e?.message || "Could not create the salary slip", "error");
                  }
                }}
                style={({ pressed }) => [styles.slipBtnOutline, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="download-outline" size={18} color={colors.brand} />
                <Text style={styles.slipBtnOutlineText}>Download PDF</Text>
              </Pressable>
              <Pressable
                testID="driver-slip-whatsapp"
                onPress={async () => {
                  if (!driver) return;
                  try {
                    const input = slipInput(driver);
                    await shareToWhatsApp({
                      html: buildSalarySlipHTML(input),
                      summary: buildSalarySlipSummary(input),
                      filename: slipFile(driver),
                    });
                  } catch (e: any) {
                    toast.show(e?.message || "Could not share the salary slip", "error");
                  }
                }}
                style={({ pressed }) => [styles.slipBtnWa, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                <Text style={styles.slipBtnWaText}>WhatsApp</Text>
              </Pressable>
            </View>
          </View>
        </DashSheet>

        {/* Decorative site skyline at the end of the dashboard. */}
        <SiteSkyline style={{ marginTop: spacing.lg }} />
      </KeyboardAwareScrollView>

      {/* Loading → Start Trip / End Trip bottom sheets — the exact
          same workflow Trip Overview offers admin & supervisor. The
          driver row is locked to the signed-in driver. */}
      <StartTripSheet
        visible={!!startTripTarget}
        trip={startTripTarget}
        onClose={() => setStartTripTarget(null)}
        onDone={load}
        lockDriver={
          user.driverId
            ? { id: user.driverId, name: driver?.name || user.name || "Driver" }
            : null
        }
        startedBy={{ userId: user.id, name: driver?.name || user.name || "Driver" }}
      />
      {/* Edit Loading — same sheet in edit mode (loading stage only). */}
      <StartTripSheet
        visible={!!editLoadingTarget}
        trip={editLoadingTarget}
        mode="edit"
        onClose={() => setEditLoadingTarget(null)}
        onDone={load}
        lockDriver={
          user.driverId
            ? { id: user.driverId, name: driver?.name || user.name || "Driver" }
            : null
        }
      />
      <EndTripSheet
        visible={!!endTripTarget}
        trip={endTripTarget}
        onClose={() => setEndTripTarget(null)}
        onDone={load}
      />

      {/* Delete-expense confirmation — a real stacked Modal (renders
          ABOVE the open Bhatta sheet). Alert.alert can't be used here:
          on Android it appears BEHIND an open Modal so the driver saw
          nothing when tapping delete; on web it's a no-op. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={!!expenseDeleteTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setExpenseDeleteTarget(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="trash-outline" size={22} color="#B91C1C" />
            </View>
            <Text style={styles.confirmTitle}>Delete expense?</Text>
            <Text style={styles.confirmMsg}>
              {expenseDeleteTarget
                ? `Delete this expenses entry of ${formatCurrency(expenseDeleteTarget.amount)}? This cannot be undone.`
                : ""}
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                testID="expense-del-cancel"
                onPress={() => setExpenseDeleteTarget(null)}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.confirmBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="expense-del-confirm"
                onPress={onConfirmDeleteExpense}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  styles.confirmBtnDanger,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.confirmBtnText, { color: "#FFFFFF" }]}>
                  Delete
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Slide-up bottom sheet used by the Attendance / Bhatta / Salary
 *  action buttons. The dashboard stays visible behind a dimmed
 *  backdrop; the sheet carries a clear title and a down-arrow close
 *  button, and its content scrolls independently. */
function DashSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.sheetBackdrop}>
        <Pressable
          testID="dash-sheet-backdrop"
          style={{ flex: 1 }}
          onPress={onClose}
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.sm) },
          ]}
        >
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable
              testID="dash-sheet-close"
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.sheetClose,
                pressed && { opacity: 0.8 },
              ]}
            >
              <Ionicons
                name="chevron-down"
                size={20}
                color={colors.onSurface}
              />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.md, paddingTop: 2 }}
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  brandLogo: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
  },
  headerCompany: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  headerName: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.3,
    marginTop: 2,
  },
  slipActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  slipBtnOutline: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slipBtnOutlineText: { fontSize: 14, fontWeight: "500", color: colors.brand },
  slipBtnWa: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 10,
    backgroundColor: "#25D366",
  },
  slipBtnWaText: { fontSize: 14, fontWeight: "500", color: "#FFFFFF" },
  brandLogoFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  brandLogoInitial: {
    fontSize: 24,
    fontWeight: "800",
    color: colors.brand,
  },
  profileMenuBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  profileMenuInitial: {
    color: colors.onBrand,
    fontSize: 16,
    fontWeight: "800",
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  logoutBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
  },
  profileCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: spacing.md,
    paddingBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  profileTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    color: "#FFFFFF",
    fontSize: 24,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  profileName: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  profileBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    flexWrap: "wrap",
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  dutyPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dutyPillText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: spacing.md,
  },
  profileMetaRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.xs,
  },
  profileMetaCell: {
    flex: 1,
    alignItems: "flex-start",
  },
  profileMetaLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    marginBottom: 3,
  },
  profileMetaValue: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  profileMetaDivider: {
    width: 1,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.xs,
  },
  attCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  attHint: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
    marginBottom: spacing.sm,
  },
  attRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  attChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
  },
  attChipText: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  statsRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  statLabel: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  statValue: {
    fontSize: 20,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  statSub: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
    textAlign: "center",
  },
  tripsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  statsStrip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm + 2,
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  statCell: { flex: 1, alignItems: "center" },
  statDivider: { width: 1, alignSelf: "stretch", backgroundColor: colors.border },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceTertiary,
    marginTop: spacing.sm,
    overflow: "hidden",
  },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.brand },
  // ── Section action buttons (Attendance / Bhatta / Salary) — distinct
  // elevated cards with a tinted icon, label and up-chevron; each opens
  // its own bottom sheet. NOT a tab bar. ──
  actionRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 80,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingVertical: spacing.sm + 2,
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  // ── Bottom sheet (DashSheet) — slides up over the dimmed dashboard ──
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
  },
  confirmIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  confirmTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: 4,
  },
  confirmMsg: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    marginBottom: spacing.md,
  },
  confirmRow: {
    flexDirection: "row",
    gap: spacing.sm,
    width: "100%",
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  confirmBtnDanger: {
    backgroundColor: "#B91C1C",
    borderColor: "#B91C1C",
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    justifyContent: "flex-end",
    // Web: RNW modal portals can stack below sticky headers — pin the
    // backdrop to the viewport with an explicit z-index.
    ...(Platform.OS === "web"
      ? ({
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 999,
        } as any)
      : {}),
  },
  sheet: {
    backgroundColor: colors.surface,
    maxHeight: "92%",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  // ── Bhatta sheet — summary cards live in src/BhattaDueSummary.tsx. ──
  monthSalaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  heroTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  heroSplit: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, marginTop: spacing.md, paddingTop: spacing.md },
  heroSplitCell: { flex: 1, minWidth: 0 },
  heroSplitLbl: { fontSize: 12, fontWeight: "600", color: colors.muted },
  heroSplitVal: { fontSize: 15, fontWeight: "800", color: colors.onSurface, fontFamily: monoFont, marginTop: 2 },
  heroLink: { flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 2, minHeight: 36, marginTop: 4 },
  heroLinkText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  tripsMeta: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  actionSub: { fontSize: 12.5, fontWeight: "700", color: colors.onSurfaceSecondary, fontFamily: monoFont, marginTop: -2 },
  monthSalaryLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
  },
  monthSalaryHint: {
    fontSize: 12.5,
    color: colors.muted,
    marginTop: 2,
  },
  monthSalaryAmt: {
    fontSize: 32,
    fontWeight: "900",
    color: colors.brand,
    fontFamily: monoFont,
    marginTop: 2,
  },
  bhattaVehLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  bhattaVehSelect: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  bhattaVehSelectText: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  bhattaEntryRow: {
    flexDirection: "row",
  },
  bhattaSaveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    minHeight: 40,
    paddingVertical: 8,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  bhattaSaveText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  bhattaGroup: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginTop: spacing.sm,
    marginBottom: 2,
  },
  bhattaDayGroup: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
  },
  bhattaDayHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 6,
  },
  bhattaDayTitle: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.onSurface,
  },
  bhattaDayTotal: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    marginTop: 1,
  },
  bhattaLoad: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
  },
  bhattaPendingPill: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bhattaPendingPillText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bhattaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bhattaRowPaid: {
    opacity: 0.85,
  },
  bhattaDelBtn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDECEC",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  bhattaAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    color: colors.brandPrimary,
    marginTop: 2,
  },
  bhattaNote: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  bhattaPaidAt: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  bhattaPaidPill: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bhattaPaidPillText: {
    color: "#065F46",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  bhattaEmpty: {
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
    marginTop: spacing.sm,
    textAlign: "center",
  },
  attMini: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  attMiniCell: { flex: 1, alignItems: "center" },
  attMiniValue: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  attMiniLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  // ---- This-month breakdown card (same as admin Salary Details,
  // Oct 2026 redesign) ----
  breakdownCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: colors.surfaceSecondary,
  },
  breakdownHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  breakdownTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  breakdownSub: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: spacing.sm,
  },
  breakdownRowLast: {
    paddingBottom: 2,
  },
  breakdownLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  breakdownHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginTop: 2,
  },
  breakdownAmt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
    maxWidth: 150,
    textAlign: "right",
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 6,
  },
  breakdownTotalLabel: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  breakdownTotalAmt: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    maxWidth: 170,
    textAlign: "right",
  },
  // MY WALLET hero card — pixel-matched to the supervisor "MY WALLET"
  // card on the Home tab (light-blue pastel panel, white circular
  // wallet badge, big balance + "Advance received" hint).
  heroWalletCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: 56,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  heroWalletBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  heroWalletLabel: {
    color: "#2563EB",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  heroWalletValue: {
    color: colors.onSurface,
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  heroWalletHint: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
  },
  financeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
  },
  financeRow: {
    flexDirection: "row",
    alignItems: "stretch",
    paddingHorizontal: spacing.sm,
  },
  financeCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 6,
  },
  financeLabel: {
    fontSize: 8,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    textAlign: "center",
  },
  financeValue: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    fontFamily: monoFont,
    marginTop: 3,
    textAlign: "center",
  },
  financeDivider: {
    height: 1,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.sm,
  },
  // ASSIGNED LOADS tabs
  loadsTabRow: {
    flexDirection: "row",
    gap: 2,
    padding: 3,
    borderRadius: 10,
    backgroundColor: colors.surfaceTertiary,
    marginBottom: spacing.md,
  },
  loadsTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 40,
    borderRadius: 8,
  },
  loadsTabActive: {
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  loadsTabText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.muted,
  },
  loadsTabTextActive: {
    color: colors.brand,
  },
  loadsTabCount: {
    minWidth: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  loadsTabCountActive: {
    backgroundColor: colors.brand,
  },
  loadsTabCountText: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brand,
  },
  loadsTabCountTextActive: {
    color: "#FFFFFF",
  },
  tripReviewNoteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
  },
  tripReviewNoteText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#EA580C",
    flex: 1,
  },
  tripsCount: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 96,
    padding: spacing.md,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  emptyText: {
    fontSize: 13,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 18,
  },
  emptySub: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    lineHeight: 16,
  },
  tripCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 6,
  },
  tripHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  tripCustomer: {
    flex: 1,
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    paddingRight: 8,
  },
  tripBadgeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  tripDatePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#FEF3C7",
  },
  tripDatePillText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#B45309",
    letterSpacing: 0.6,
  },
  // DC number as a proper badge — sits next to the date pill in the
  // card header instead of inline text on the date row.
  tripDcPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.brandSecondary,
  },
  tripDcPillText: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onBrandSecondary,
    letterSpacing: 0.6,
    fontFamily: monoFont,
  },
  tripStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tripStatusPillText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tripText: {
    flex: 1,
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "600",
    lineHeight: 17,
  },
  tripDriverText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "500",
    color: colors.muted,
  },
  tripTextMuted: { color: colors.muted, fontWeight: "500" },
  tripCost: { color: colors.onSurface, fontWeight: "800" },
  tripKm: { fontSize: 12.5, flexShrink: 0 },
  tripSub: { fontSize: 12, color: colors.muted, fontWeight: "500", marginTop: -4 },
  tripFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.sm,
    marginTop: 2,
  },
  reviewChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.warningBg,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  reviewChipText: { fontSize: 12.5, fontWeight: "700", color: colors.warningStrong },
  qtyStrip: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 8,
    marginTop: 2,
  },
  qtyCell: { flex: 1, alignItems: "center", paddingHorizontal: 4 },
  qtyCellDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  qtyLabel: { fontSize: 12, fontWeight: "600", color: colors.muted },
  qtyValue: { fontSize: 14, fontWeight: "800", color: colors.onSurface, marginTop: 1 },
  tripActionRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: 6,
  },
  tripLoadingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    height: 44,
    paddingVertical: 0,
    borderRadius: radius.md,
    backgroundColor: "#2563EB",
    // Web: no dark focus ring around the pressed button.
    ...(Platform.OS === "web" ? ({ outlineWidth: 0 } as any) : {}),
  },
  // Locked Start Loading — same size/shape, just greyed with a lock
  // icon while another load is active (one-active-load rule).
  tripLoadingBtnLocked: {
    backgroundColor: colors.muted,
  },
  // Loading stage: Edit Loading (outline) + End Trip (primary) share
  // the row 50/50 with a 44px thumb target.
  tripEditBtn: {
    flex: 1,
    flexBasis: 0,
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.inputBorder,
  },
  tripActionHalf: { flex: 1, flexBasis: 0, justifyContent: "center" },
  tripLoadingBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
});

// Suppress unused Platform import warning — kept for future device
// specific tweaks (haptic feedback on attendance mark).
void Platform;
