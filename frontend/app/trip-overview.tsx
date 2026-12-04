import { SegmentTabs } from "../src/SegmentTabs";
import { appAlert } from "../src/ActionPopup";
import { PrimaryFab, useFabCollapse } from "../src/PrimaryFab";
import { cancelDelete, isPendingDelete, scheduleDelete, UNDO_MS } from "../src/undoDelete";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { NewTripHighlight, waitCardFadeOut } from "../src/NewTripHighlight";
import { colors, listCard, spacing } from "../src/theme";
import { useSyncedLoader } from "../src/sync";
import { ListSkeleton } from "../src/ListSkeleton";
import {
  cancelTrip,
  deleteTrip,
  formatCurrency,
  getTripLinkedExpenses,
  formatDate,
  getCurrentUser,
  listDrivers,
  listLoadingPoints,
  listSuppliers,
  listTrips,
  pushSystemNotification,
  restoreTrip,
  updateTrip,
  formatDcNo,
} from "../src/store";
import { PickerModal } from "../src/Picker";
import { StartTripSheet, EndTripSheet } from "../src/TripFlowSheets";
import { TripStatusTimeline } from "../src/TripStatusTimeline";
import { TripPaidBadge } from "../src/TripPaidBadge";
import { tripRouteKm } from "../src/TripDistanceRow";
import type { Customer, Driver, LoadingPoint, Trip } from "../src/types";
import { tripSupplierInfo } from "../src/tripSupplier";
import { hasAccess, useAuth } from "../src/auth";
import { useIsSupplier } from "../src/useIsSupplier";
import { useToast } from "../src/Toast";

/**
 * Trip Overview — three filtered lists of trips created via the
 * quick "Create New Trip" flow (status="new") and beyond:
 *
 *   • New       — status="new" and trip date ≥ today
 *   • Pending   — status="new" and trip date < today (derived, not
 *                 persisted — the underlying trip stays in `new`
 *                 status so tapping opens Add Trip normally)
 *   • Cancelled — status="cancelled"
 *
 * We derive Pending from `new + date-past` instead of storing a
 * separate status so there's no auto-migration to run on old data
 * and the same trip continues along the existing lifecycle when
 * loaded.
 */

type TabKey = "new" | "pending" | "cancelled";
const TABS: { key: TabKey; label: string; color: string }[] = [
  { key: "new", label: "New", color: "#2563EB" },
  { key: "pending", label: "Pending", color: colors.warning },
  { key: "cancelled", label: "Cancelled", color: "#B91C1C" },
];

function todayISOdate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Local-timezone YYYY-MM-DD for a trip. Using `Date` and formatting via
 * local getters (instead of slicing the raw ISO) prevents UTC-boundary
 * bugs — a trip saved at `2026-06-19T18:30:00.000Z` (midnight IST on
 * the 20th) was previously bucketed as the 19th and landed in Pending
 * the moment IST rolled past midnight. Also tolerates missing / invalid
 * dates by returning today's date (so a freshly-created trip never
 * "disappears" into Pending because of a save-time race).
 */
function tripDateISO(t: Trip): string {
  const raw = (t.date || "").trim();
  if (!raw) return todayISOdate();
  const d = new Date(raw);
  if (isNaN(d.getTime())) return todayISOdate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Group-header label for a date bucket. */
function dateGroupLabel(diff: number): string {
  if (diff === 0) return "TODAY";
  if (diff === 1) return "TOMORROW";
  if (diff === -1) return "YESTERDAY";
  if (diff > 1) return `${diff} DAYS MORE`;
  return `${-diff} DAYS AGO`;
}

/** Material-wise load count line for a date group, e.g. "M.Sand × 2  6MM × 1". */
function materialCounts(list: Trip[]): string {
  const m = new Map<string, number>();
  for (const t of list) {
    const k = (t.materialName || "—").trim() || "—";
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].map(([k, n]) => `${k} × ${n}`).join("    ");
}

export default function TripOverviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  // Material Suppliers (no Drivers module) can't assign drivers.
  const isSupplier = useIsSupplier();
  const canDrivers = hasAccess(me, "canAccessDrivers") && !isSupplier;
  const [trips, setTrips] = useState<Trip[]>([]);
  // Card currently animating out (cancel / delete) — same system as Trips tab.
  const [fadingId, setFadingId] = useState<string | null>(null);
  const fab = useFabCollapse();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loadingPoints, setLoadingPoints] = useState<LoadingPoint[]>([]);
  const [suppliers, setSuppliers] = useState<Customer[]>([]);
  // Supplier payment status is accounting info — admins only.
  const showSupplier = me?.role !== "driver" && me?.role !== "supervisor";
  const [active, setActive] = useState<TabKey>("new");
  const [refreshing, setRefreshing] = useState(false);
  // Driver-assignment state — the trip whose "Assign Driver" button was
  // tapped, plus the picker visibility flag.
  const [assignTarget, setAssignTarget] = useState<Trip | null>(null);
  const [assigning, setAssigning] = useState(false);
  // Loading → End Trip bottom-sheet flow: which trip is in which sheet.
  const [startTripTarget, setStartTripTarget] = useState<Trip | null>(null);
  const [endTripTarget, setEndTripTarget] = useState<Trip | null>(null);
  // Sheet modes — "edit" reopens the same sheets for an in-flight
  // (Edit Loading) or completed (Edit Delivery) trip WITHOUT flipping
  // its status, so entry mistakes can be fixed in place.
  const [startSheetMode, setStartSheetMode] = useState<"start" | "edit">("start");
  const [endSheetMode, setEndSheetMode] = useState<"end" | "edit">("end");

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const [list, dr, lp, sups] = await Promise.all([
      listTrips(),
      listDrivers(),
      listLoadingPoints(),
      listSuppliers(),
    ]);
    setTrips(list.filter((x) => !isPendingDelete(x.id)));
    setDrivers(dr);
    setLoadingPoints(lp);
    setSuppliers(sups);
    setFirstLoadDone(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const today = todayISOdate();

  const buckets = useMemo(() => {
    const b: Record<TabKey, Trip[]> = { new: [], pending: [], cancelled: [] };
    for (const t of trips) {
      if (t.status === "cancelled") {
        b.cancelled.push(t);
      } else if (
        t.status === "new" ||
        t.status === "loading" ||
        t.status === "completed"
      ) {
        // "loading" = trip started from the Loading bottom sheet but not
        // ended yet; "completed" = Trip End done, waiting for "Save &
        // Move to Draft". Both are still in-flight new trips from the
        // overview's perspective, so we bucket them exactly like "new".
        const d = tripDateISO(t);
        if (d < today) b.pending.push(t);
        else b.new.push(t);
      }
    }
    // Sort newest first per bucket
    for (const k of Object.keys(b) as TabKey[]) {
      b[k].sort((a, c) => (c.createdAt || "").localeCompare(a.createdAt || ""));
    }
    return b;
  }, [trips, today]);

  const filtered = buckets[active];

  /** Date-grouped view of the active tab. Group order: TODAY first, then
      YESTERDAY, then future dates ascending (TOMORROW, 2 DAYS MORE, …),
      then older past dates (most recent first). */
  const dateGroups = useMemo(() => {
    const byDate = new Map<string, Trip[]>();
    for (const t of filtered) {
      const iso = tripDateISO(t);
      const arr = byDate.get(iso) || [];
      arr.push(t);
      byDate.set(iso, arr);
    }
    const todayStart = new Date(`${today}T00:00:00`).getTime();
    return [...byDate.entries()]
      .map(([iso, list]) => ({
        iso,
        diff: Math.round(
          (new Date(`${iso}T00:00:00`).getTime() - todayStart) / 86400000,
        ),
        list,
      }))
      .sort((a, b) => {
        // Rank: today=0, yesterday=1, future=2, older past=3
        const ra = a.diff === 0 ? 0 : a.diff === -1 ? 1 : a.diff > 0 ? 2 : 3;
        const rb = b.diff === 0 ? 0 : b.diff === -1 ? 1 : b.diff > 0 ? 2 : 3;
        if (ra !== rb) return ra - rb;
        if (ra === 2) return a.diff - b.diff; // future ascending
        return b.diff - a.diff; // past: most recent first
      });
  }, [filtered, today]);

  const onCancel = useCallback(
    (t: Trip) => {
      const doIt = async () => {
        try {
          setFadingId(t.id);
          await waitCardFadeOut();
          await cancelTrip(t.id);
          toast.success("Trip cancelled.");
          await load();
        } catch (e: any) {
          toast.error(e?.message || "Could not cancel.");
        } finally {
          setFadingId(null);
        }
      };
      appAlert("Cancel trip?", "The trip will move to Cancelled.", [
        { text: "Keep", style: "cancel" },
        { text: "Cancel Trip", style: "destructive", onPress: doIt },
      ]);
    },
    [load, toast],
  );

  /** Permanently remove a cancelled trip (irreversible). */
  const onDelete = useCallback(
    (t: Trip, allowCancel?: boolean) => {
      const doIt = async () => {
        setFadingId(t.id);
        await waitCardFadeOut();
        scheduleDelete(t.id, () => deleteTrip(t.id));
        setTrips((l) => l.filter((x) => x.id !== t.id));
        setFadingId(null);
        toast.show("Trip deleted", "info", {
          durationMs: UNDO_MS,
          action: {
            label: "Undo",
            onPress: () => {
              if (cancelDelete(t.id)) {
                toast.success("Trip restored");
                load();
              }
            },
          },
        });
      };
      void getTripLinkedExpenses(t.id)
        .catch(() => ({ count: 0, total: 0 }))
        .then(({ count, total }) =>
        appAlert(
          "Delete trip?",
          `Are you sure you want to delete this trip?${
            count > 0
              ? `\nIts ${count} linked expense${count === 1 ? "" : "s"} (${formatCurrency(total)}) will also be deleted.`
              : ""
          }`,
          [
            { text: "Cancel", style: "cancel" },
            // Non-cancelled trips can also be moved to Cancelled from here.
            ...(allowCancel ? [{ text: "Cancel Trip", onPress: () => onCancel(t) }] : []),
            { text: "Delete", style: "destructive" as const, onPress: doIt },
          ],
        ),
      );
    },
    [load, toast, onCancel],
  );

  /** Bring a cancelled trip back to "new" and jump straight into the
   *  Loading step (Add Trip screen) so the operator can complete it. */
  const onReload = useCallback(
    async (t: Trip) => {
      try {
        await restoreTrip(t.id);
        toast.success("Trip re-opened — continue in Loading.");
        router.push(`/add-trip?editId=${t.id}` as any);
      } catch (e: any) {
        toast.error(e?.message || "Could not reload.");
      }
    },
    [router, toast],
  );

  /** Completed trip → Draft. Only reachable after the full Loading →
   *  End Trip flow finished (status "completed"). */
  const onMoveDraft = useCallback(
    async (t: Trip) => {
      try {
        await updateTrip(t.id, { status: "draft" });
        toast.success("Trip saved & moved to Draft.");
        await load();
      } catch (e: any) {
        toast.error(e?.message || "Could not move to Draft.");
      }
    },
    [load, toast],
  );

  /** Count non-cancelled trips already assigned to a driver on the same
   *  date as `target` (excluding the target itself). Used to warn about
   *  overlapping assignments — the assigner must explicitly confirm. */
  const driverOverlapOnDate = useCallback(
    (driverId: string, target: Trip): Trip[] =>
      trips.filter(
        (t) =>
          t.id !== target.id &&
          t.driverId === driverId &&
          t.status !== "cancelled" &&
          tripDateISO(t) === tripDateISO(target),
      ),
    [trips],
  );

  /** Commit the assignment: update the trip (driverName denorm + sync
   *  are handled inside updateTrip) and fire an in-app notification
   *  addressed to the driver's login user so their next sync poll shows
   *  it on the Driver Dashboard. */
  const commitAssign = useCallback(
    async (trip: Trip, driver: Driver) => {
      setAssigning(true);
      try {
        const me = await getCurrentUser();
        await updateTrip(trip.id, {
          driverId: driver.id,
          driverName: driver.name,
          assignedByUserId: me?.id || null,
          assignedByName: me?.name || null,
        });
        // Notify the driver — only when their login is enabled (the
        // Driver record carries the linked userId) AND the assignment
        // actually changed (re-picking the same driver shouldn't spam
        // another ping). Silently skipped otherwise.
        if (driver.userId && trip.driverId !== driver.id) {
          try {
            await pushSystemNotification({
              kind: "trip_assigned",
              title: "New trip assigned",
              body: `${trip.customerName || "Customer"}  ${trip.materialName || "Material"}  ${tripDateISO(trip)}`,
              href: "/driver-dashboard",
              targetRole: "driver",
              targetUserId: driver.userId,
            });
          } catch {
            /* notification is best-effort — the trip row itself syncs */
          }
        }
        toast.success(`Assigned to ${driver.name}`);
        await load();
      } catch (e: any) {
        toast.error(e?.message || "Could not assign driver.");
      } finally {
        setAssigning(false);
        setAssignTarget(null);
      }
    },
    [load, toast],
  );

  /** Driver picked in the modal — guard against same-day overlap, then
   *  commit (after explicit confirmation when a conflict exists). */
  const onPickDriver = useCallback(
    (driverId: string) => {
      const trip = assignTarget;
      const driver = drivers.find((d) => d.id === driverId);
      if (!trip || !driver) return;
      const clashes = driverOverlapOnDate(driverId, trip);
      if (clashes.length === 0) {
        commitAssign(trip, driver);
        return;
      }
      const dateLabel = tripDateISO(trip);
      const msg = `${driver.name} already has ${clashes.length} trip${clashes.length === 1 ? "" : "s"} on ${dateLabel}. Assign this trip anyway?`;
      appAlert("Driver already booked", msg, [
        { text: "No", style: "cancel" },
        { text: "Assign Anyway", onPress: () => commitAssign(trip, driver) },
      ]);
    },
    [assignTarget, drivers, driverOverlapOnDate, commitAssign],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Trip Overview"
      />
      <SegmentTabs
        testIDPrefix="trip-overview-tab"
        value={active}
        onChange={setActive}
        tabs={TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count: t.key === "new" ? undefined : buckets[t.key].length,
        }))}
      />

      <ScrollView
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: insets.bottom + 120,
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {!firstLoadDone && filtered.length === 0 ? (
          <ListSkeleton rows={4} />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="cube-outline" size={40} color={colors.muted} />
            <Text style={styles.emptyTitle}>
              No {TABS.find((t) => t.key === active)?.label} trips
            </Text>
            <Text style={styles.emptyHint}>
              {active === "new"
                ? "Tap New Trip below to add one."
                : active === "pending"
                  ? isSupplier
                    ? "Trips whose date is in the past and haven't been delivered yet show up here."
                    : "Trips whose date is in the past and haven't been loaded yet show up here."
                  : "Trips you cancel appear here — Reload re-opens them for Loading, Delete removes them forever."}
            </Text>
          </View>
        ) : (
          dateGroups.map((g) => (
            // Whole date group fades + collapses with its LAST card.
            <NewTripHighlight key={g.iso} active={false} quiet removing={g.list.length === 1 && g.list[0].id === fadingId}>
            <View style={styles.dateGroup}>
              {/* Date header: dynamic label + actual date + material-wise
                  load count for that date. */}
              <View style={styles.dateHead} testID={`date-group-${g.iso}`}>
                <View
                  style={[
                    styles.datePill,
                    g.diff <= -2 && { backgroundColor: colors.surfaceTertiary },
                  ]}
                >
                  <Text
                    style={[
                      styles.datePillText,
                      g.diff <= -2 && { color: colors.onSurfaceSecondary },
                    ]}
                  >
                    {dateGroupLabel(g.diff)}
                  </Text>
                </View>
                <Text style={styles.dateHeadText}>
                  {formatDate(`${g.iso}T00:00:00`)}
                </Text>
                <Text style={styles.dateHeadCount}>
                  {g.list.length} load{g.list.length === 1 ? "" : "s"}
                </Text>
              </View>
              <Text style={styles.dateHeadSub}>{materialCounts(g.list)}</Text>
              {g.list.map((t) => (
                <NewTripHighlight key={t.id} active={false} removing={t.id === fadingId}>
                <TripCard
                  trip={t}
                  loadingPoints={loadingPoints}
                  suppliers={showSupplier ? suppliers : undefined}
                  statusColor={
                    t.status === "completed"
                      ? "#16A34A"
                      : TABS.find((x) => x.key === active)!.color
                  }
                  statusLabel={t.status === "completed" ? "completed" : active}
                  onOpen={() => router.push(`/add-trip?editId=${t.id}` as any)}
                  onCancel={active === "cancelled" ? undefined : () => onCancel(t)}
                  onDelete={() => onDelete(t, active !== "cancelled")}
                  onReload={active === "cancelled" ? () => onReload(t) : undefined}
                  onAssign={
                    !canDrivers || active === "cancelled" || t.status === "completed"
                      ? undefined
                      : () => setAssignTarget(t)
                  }
                  // Material Suppliers have no Loading → Unloading sheets
                  // (vehicle/driver/loading point) — every step opens the
                  // supplier Add Trip form instead.
                  onStartTrip={() => {
                    if (isSupplier) return router.push(`/add-trip?editId=${t.id}` as any);
                    setStartSheetMode("start");
                    setStartTripTarget(t);
                  }}
                  onEndTrip={() => {
                    if (isSupplier) return router.push(`/add-trip?editId=${t.id}` as any);
                    setEndSheetMode("end");
                    setEndTripTarget(t);
                  }}
                  onEditLoading={() => {
                    if (isSupplier) return router.push(`/add-trip?editId=${t.id}` as any);
                    setStartSheetMode("edit");
                    setStartTripTarget(t);
                  }}
                  onEditDelivery={() => {
                    if (isSupplier) return router.push(`/add-trip?editId=${t.id}` as any);
                    setEndSheetMode("edit");
                    setEndTripTarget(t);
                  }}
                  onMoveDraft={() => onMoveDraft(t)}
                />
                </NewTripHighlight>
              ))}
            </View>
            </NewTripHighlight>
          ))
        )}
      </ScrollView>

      <PrimaryFab
        testID="trip-overview-fab-create"
        label="New Trip"
        collapsed={fab.collapsed}
        onPress={() => router.push("/create-new-trip")}
        bottom={insets.bottom + spacing.lg}
      />

      {/* Driver picker — opened from a card's "Assign Driver" button. */}
      <PickerModal
        visible={!!assignTarget}
        onClose={() => (assigning ? null : setAssignTarget(null))}
        title={
          assignTarget
            ? `Assign Driver — ${assignTarget.customerName || "Trip"}`
            : "Assign Driver"
        }
        options={drivers
          .filter((d) => !d.disabled || d.id === assignTarget?.driverId)
          .map((d) => ({
            id: d.id,
            label: d.name,
          }))}
        onSelect={onPickDriver}
        emptyText="No drivers yet — add one from Manage → Drivers"
        testID="assign-driver-picker"
      />

      {/* Loading → Start Trip sheet (bottom popup) and End Trip sheet.
          Shared with the Driver Dashboard so every role follows the
          exact same workflow. */}
      <StartTripSheet
        visible={!!startTripTarget}
        trip={startTripTarget}
        mode={startSheetMode}
        onClose={() => setStartTripTarget(null)}
        onDone={load}
      />
      <EndTripSheet
        visible={!!endTripTarget}
        trip={endTripTarget}
        mode={endSheetMode}
        onClose={() => setEndTripTarget(null)}
        onDone={load}
      />
    </View>
  );
}

function TripCard({
  trip,
  statusColor,
  statusLabel,
  loadingPoints,
  suppliers,
  onOpen,
  onCancel,
  onDelete,
  onReload,
  onAssign,
  onStartTrip,
  onEndTrip,
  onEditLoading,
  onEditDelivery,
  onMoveDraft,
}: {
  trip: Trip;
  statusColor: string;
  statusLabel: string;
  loadingPoints?: LoadingPoint[];
  /** Admin only — shows the purchase's supplier + paid status. */
  suppliers?: Customer[];
  onOpen: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
  onReload?: () => void;
  onAssign?: () => void;
  onStartTrip?: () => void;
  onEndTrip?: () => void;
  onEditLoading?: () => void;
  onEditDelivery?: () => void;
  onMoveDraft?: () => void;
}) {
  const isSupplier = useIsSupplier();
  const router = useRouter();
  const sup = suppliers ? tripSupplierInfo(trip, loadingPoints || [], suppliers) : null;
  return (
    <Pressable
      testID={`trip-card-${trip.id}`}
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.customer} numberOfLines={1}>
          {trip.customerName || "-"}
        </Text>
        <View style={styles.badgeRow}>
          {/* Stage is shown by the timeline; the pill stays only for
              cancelled trips (no timeline there). */}
          {trip.status === "cancelled" ? (
            <View style={[styles.statusPill, { backgroundColor: statusColor }]}>
              <Text style={styles.statusText}>{statusLabel.toUpperCase()}</Text>
            </View>
          ) : null}
          {/* ✕ → Delete confirmation (Cancel / Delete) — no overflow menu. */}
          {onDelete ? (
            <Pressable
              testID={`trip-x-delete-${trip.id}`}
              accessibilityLabel="Delete trip"
              accessibilityRole="button"
              onPress={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.moreBtn, pressed && { opacity: 0.7, backgroundColor: colors.errorBg }]}
            >
              <Ionicons name="close" size={20} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {trip.dcNo ? (
        <Text style={styles.cardSub} numberOfLines={1}>{`DC ${formatDcNo(trip.dcNo)}`}</Text>
      ) : null}
      <TripStatusTimeline
        status={trip.status}
        variant={isSupplier ? "supplier" : "driver"}
        assigned={!!trip.driverId}
        testID={`trip-timeline-${trip.id}`}
      />
      {/* "Supplier Paid ✓  payee  date" — appears only once the
          Pay Now QR flow has marked this trip's purchase paid. */}
      <TripPaidBadge trip={trip} testID={`trip-paid-badge-${trip.id}`} />
      {/* Compact body — same layout as the driver card. */}
      <View style={styles.rowLine}>
        <Ionicons name="cube-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText} numberOfLines={1}>
          {trip.materialName || "-"}
          {trip.vehicleNumber ? (
            <Text style={styles.rowMuted}>{`  ·  ${trip.vehicleNumber}`}</Text>
          ) : null}
        </Text>
      </View>
      {(() => {
        const site =
          trip.deliveryPlaceName ||
          trip.siteLocation ||
          trip.siteLandmark ||
          (trip.deliveryAddress || "").split(",")[0] ||
          "";
        const from = trip.loadingPointName || "";
        const km = tripRouteKm(trip, loadingPoints);
        if (!from && !site) return null;
        // Material Supply has no loading point → show the site only.
        if (isSupplier) {
          return (
            <View style={styles.rowLine} testID={`trip-distance-${trip.id}`}>
              <Ionicons name="location-outline" size={14} color={colors.muted} />
              <Text style={styles.rowText} numberOfLines={2}>
                {site ? site : <Text style={styles.rowMuted}>Site pending</Text>}
              </Text>
            </View>
          );
        }
        return (
          <View style={styles.rowLine} testID={`trip-distance-${trip.id}`}>
            <Ionicons name="location-outline" size={14} color={colors.muted} />
            <Text style={styles.rowText} numberOfLines={2}>
              {from ? from : <Text style={styles.rowMuted}>Loading point</Text>}
              <Text style={styles.rowMuted}>{"  →  "}</Text>
              {site ? site : <Text style={styles.rowMuted}>Site pending</Text>}
            </Text>
            {km != null ? (
              <Text style={[styles.rowMuted, { fontSize: 12.5 }]}>{`${km.toFixed(1)} km`}</Text>
            ) : null}
          </View>
        );
      })()}
      {trip.purchaseQuantity != null && trip.purchaseRate != null ? (
        <View style={styles.rowLine} testID={`trip-qty-line-${trip.id}`}>
          <Ionicons name="scale-outline" size={14} color={colors.muted} />
          <Text style={styles.rowText} numberOfLines={1}>
            <Text style={styles.rowMuted}>
              {`Qty ${+Number(trip.purchaseQuantity).toFixed(3)} × ${formatCurrency(Number(trip.purchaseRate)).replace(/\.00$/, "")} = `}
            </Text>
            <Text style={{ fontWeight: "800" }}>
              {formatCurrency(Number(trip.purchaseQuantity) * Number(trip.purchaseRate)).replace(/\.00$/, "")}
            </Text>
          </Text>
        </View>
      ) : null}
      {sup ? (
        <Pressable
          testID={`trip-supplier-line-${trip.id}`}
          onPress={() => router.push(`/supplier/${sup.supplierId}` as any)}
          hitSlop={{ top: 8, bottom: 8 }}
          accessibilityRole="link"
          style={({ pressed }) => [styles.rowLine, { minHeight: 28 }, pressed && { opacity: 0.6 }]}
        >
          <Ionicons name="storefront-outline" size={14} color={colors.muted} />
          <Text style={styles.rowText} numberOfLines={2}>
            <Text style={{ fontWeight: "700" }}>{sup.name}</Text>
            <Text style={styles.rowMuted}>{"  ·  "}</Text>
            <Text
              style={{
                fontWeight: "700",
                fontSize: 12.5,
                color: sup.tone === "paid" ? colors.success : sup.tone === "partial" ? colors.warningStrong : colors.muted,
              }}
            >
              {sup.status}
            </Text>
          </Text>
          <Ionicons name="chevron-forward" size={14} color={colors.muted} />
        </Pressable>
      ) : null}
      {trip.cancelledAt ? (
        <View style={styles.rowLine}>
          <Ionicons name="close-circle-outline" size={14} color={colors.muted} />
          <Text style={styles.rowMuted}>{`Cancelled ${formatDate(trip.cancelledAt)}`}</Text>
        </View>
      ) : null}
      {trip.driverId && trip.driverName ? (
        <View style={styles.rowLine} testID={`trip-driver-${trip.id}`}>
          <Ionicons name="person-circle-outline" size={14} color={colors.muted} />
          <Text style={styles.driverRowText}>{trip.driverName}</Text>
        </View>
      ) : null}
      {/* Action row — Assign/Change Driver + Loading → End Trip flow.
          The full-width Cancel button was replaced by the compact ✕
          icon next to the status badge; `onCancel` still gates the
          whole row because only non-cancelled tabs render it.
          Flow: "new" → Loading opens the Start Trip sheet; "loading" →
          End Trip opens the End Trip sheet; "completed" → only the
          Save & Move to Draft button shows. */}
      {/* Action row — stage-wise (Oct 2026 workflow):
          - NEW       → Assign/Change Driver + Loading. The driver can
                        still be swapped freely here — nothing (bhatta,
                        advance) is recorded against them yet.
          - LOADING   → Edit Loading (fix entry mistakes, incl. a warned
                        driver swap inside the sheet) + End Trip. The
                        standalone Change Driver button hides from here
                        on so mid-trip swaps never split records.
          - COMPLETED → Edit Delivery (site / unloading date / POD) +
                        Save & Move to Draft.
          `onCancel` still gates the row — only non-cancelled tabs
          render it. */}
      {onCancel ? (
        <View style={styles.actionRow}>
          {onAssign && trip.status === "new" ? (
            <Pressable
              testID={`trip-assign-${trip.id}`}
              onPress={(e) => {
                e.stopPropagation();
                onAssign();
              }}
              style={({ pressed }) => [
                styles.smallAssign,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name={trip.driverId ? "checkmark-circle" : "person-add-outline"}
                size={14}
                color={trip.driverId ? "#166534" : "#1D4ED8"}
              />
              <Text
                style={[
                  styles.smallAssignText,
                  trip.driverId ? { color: "#166534" } : null,
                ]}
                numberOfLines={1}
              >
                {trip.driverId ? "Change Driver" : "Assign Driver"}
              </Text>
            </Pressable>
          ) : null}
          {trip.status === "new" ? (
            <Pressable
              testID={`trip-loading-${trip.id}`}
              onPress={(e) => {
                e.stopPropagation();
                onStartTrip?.();
              }}
              style={({ pressed }) => [
                styles.smallPrimary,
                { flex: 1 },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name={isSupplier ? "checkmark-done" : "arrow-forward"} size={14} color="#FFFFFF" />
              <Text style={styles.smallPrimaryText}>{isSupplier ? "Mark Delivered" : "Start Loading"}</Text>
            </Pressable>
          ) : null}
          {trip.status === "loading" ? (
            <>
              {onEditLoading ? (
                <Pressable
                  testID={`trip-edit-loading-${trip.id}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    onEditLoading();
                  }}
                  style={({ pressed }) => [
                    styles.smallOutline,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="create-outline" size={13} color={colors.brand} />
                  <Text style={styles.smallOutlineText}>{isSupplier ? "Edit" : "Edit Loading"}</Text>
                </Pressable>
              ) : null}
              <Pressable
                testID={`trip-end-${trip.id}`}
                onPress={(e) => {
                  e.stopPropagation();
                  onEndTrip?.();
                }}
                style={({ pressed }) => [
                  styles.smallPrimary,
                  { flex: 1 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="stop-circle-outline" size={14} color="#FFFFFF" />
                <Text style={styles.smallPrimaryText}>{isSupplier ? "Mark Delivered" : "End Trip"}</Text>
              </Pressable>
            </>
          ) : null}
          {trip.status === "completed" ? (
            <>
              {onEditLoading && !isSupplier ? (
                <Pressable
                  testID={`trip-edit-loading-${trip.id}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    appAlert(
                      "Edit loading details?",
                      "This trip is already delivered. Changing vehicle, quantity, rate or bhatta may change ledger and invoice amounts.",
                      [
                        { text: "Cancel", style: "cancel" },
                        { text: "Continue", onPress: () => onEditLoading() },
                      ],
                    );
                  }}
                  style={({ pressed }) => [
                    styles.smallOutline,
                    styles.triBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.smallOutlineText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Edit Loading</Text>
                </Pressable>
              ) : null}
              {onEditDelivery ? (
                <Pressable
                  testID={`trip-edit-delivery-${trip.id}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    onEditDelivery();
                  }}
                  style={({ pressed }) => [
                    styles.smallOutline,
                    styles.triBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.smallOutlineText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{isSupplier ? "Edit" : "Edit Delivery"}</Text>
                </Pressable>
              ) : null}
              <Pressable
                testID={`trip-move-draft-${trip.id}`}
                onPress={(e) => {
                  e.stopPropagation();
                  onMoveDraft?.();
                }}
                style={({ pressed }) => [
                  styles.smallPrimary,
                  styles.triBtn,
                  { backgroundColor: "#16A34A" },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.smallPrimaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>Move to Draft</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : (
        /* Cancelled cards — Reload reopens the trip back at the Loading
           step (status flips to "new" first so the overview re-buckets
           it), Delete permanently removes the record. */
        <View style={styles.actionRow}>
          <Pressable
            testID={`trip-reload-${trip.id}`}
            onPress={(e) => {
              e.stopPropagation();
              onReload?.();
            }}
            style={({ pressed }) => [
              styles.smallPrimary,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="reload-outline" size={14} color="#FFFFFF" />
            <Text style={styles.smallPrimaryText}>Reload</Text>
          </Pressable>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceHome },
  tabsRow: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  // 40px segmented control (same as the driver Assigned Loads tabs).
  tabsInner: {
    flexDirection: "row",
    gap: 2,
    padding: 3,
    margin: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 10,
    backgroundColor: colors.surfaceTertiary,
  },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  tabActive: {
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  tabLabel: { fontSize: 12.5, fontWeight: "700", color: colors.muted },
  cardSub: { fontSize: 12, color: colors.muted, fontWeight: "500", marginTop: -4 },
  rowMuted: { color: colors.muted, fontWeight: "500", fontSize: 13 },
  // Delivered row: three equal-width 44px buttons.
  triBtn: { flex: 1, flexBasis: 0, paddingHorizontal: 6, minWidth: 0 },
  moreBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCard: { marginTop: spacing.xl, alignItems: "center", padding: spacing.lg },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 8 },
  emptyHint: { fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 4 },
  card: {
    ...listCard,
    gap: 6,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  customer: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    flex: 1,
    paddingRight: 8,
  },
  statusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  statusText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  datePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: "#FEF3C7",
  },
  datePillText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  dateGroup: { marginBottom: spacing.xs },
  dateHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  dateHeadText: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.1,
    flex: 1,
  },
  dateHeadCount: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
  },
  dateHeadSub: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    marginTop: 2,
    marginBottom: spacing.xs,
    marginLeft: 2,
  },
  rowLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowText: { fontSize: 13, color: colors.onSurface, flex: 1 },
  // Compact ✕ cancel icon that sits immediately right of the status
  // badge in the card header — same cancel flow, much less visual noise.
  // "Assign Driver" — blue outline when unassigned, green tint once a
  // driver is on the trip (button flips to "Change Driver").
  smallAssign: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  smallAssignText: { color: "#1D4ED8", fontSize: 12, fontWeight: "700" },
  driverRowText: {
    fontSize: 12.5,
    fontWeight: "500",
    color: colors.muted,
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    marginTop: 8,
    gap: 8,
  },
  smallPrimary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  smallOutline: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.brand,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  smallOutlineText: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  smallPrimaryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
});
