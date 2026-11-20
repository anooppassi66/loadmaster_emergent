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
import { colors, radius, spacing } from "../src/theme";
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
  listTrips,
  pushSystemNotification,
  restoreTrip,
  updateTrip,
} from "../src/store";
import { PickerModal } from "../src/Picker";
import { StartTripSheet, EndTripSheet } from "../src/TripFlowSheets";
import { TripStatusTimeline } from "../src/TripStatusTimeline";
import { TripPaidBadge } from "../src/TripPaidBadge";
import { TripDistanceRow } from "../src/TripDistanceRow";
import type { Driver, LoadingPoint, Trip } from "../src/types";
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
  { key: "pending", label: "Pending", color: "#F59E0B" },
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

/** Whole days from today (local midnight) to the trip date:
    0 = today, 1 = tomorrow, 2 = day after, negative = past. */
function tripDayDiff(t: Trip): number {
  const d = new Date(`${tripDateISO(t)}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}

/** Dynamic date label shown next to the status badge on every trip card:
    TODAY / TOMORROW / N DAYS MORE / YESTERDAY. Older past dates show
    nothing (the group header already carries the date). */
function tripDateLabel(t: Trip): string | null {
  const diff = tripDayDiff(t);
  if (diff === 0) return "TODAY";
  if (diff === 1) return "TOMORROW";
  if (diff === -1) return "YESTERDAY";
  if (diff > 1) return `${diff} DAYS MORE`;
  return null;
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
    const [list, dr, lp] = await Promise.all([
      listTrips(),
      listDrivers(),
      listLoadingPoints(),
    ]);
    setTrips(list.filter((x) => !isPendingDelete(x.id)));
    setDrivers(dr);
    setLoadingPoints(lp);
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

  const counts = { new: buckets.new.length, pending: buckets.pending.length, cancelled: buckets.cancelled.length };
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
    (t: Trip) => {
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
      void getTripLinkedExpenses(t.id).then(({ count, total }) =>
        appAlert(
          "Delete permanently?",
          `You can tap Undo within 5 seconds to bring it back.${
            count > 0
              ? `\nIts ${count} linked expense${count === 1 ? "" : "s"} (${formatCurrency(total)}) will also be deleted.`
              : ""
          }`,
          [
            { text: "Keep", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: doIt },
          ],
        ),
      );
    },
    [load, toast],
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
        subtitle="New · Pending · Cancelled"
        onBack={() => router.back()}
      />
      <View style={styles.tabsRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsInner}
        >
          {TABS.map((t) => {
            const isActive = active === t.key;
            return (
              <Pressable
                key={t.key}
                testID={`trip-overview-tab-${t.key}`}
                onPress={() => setActive(t.key)}
                style={[
                  styles.tab,
                  isActive && { backgroundColor: t.color, borderColor: t.color },
                ]}
              >
                <Text style={[styles.tabLabel, isActive && { color: "#FFFFFF" }]}>
                  {t.label} ({counts[t.key]})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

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
                ? "Create a trip from the Create New Trip button on Home."
                : active === "pending"
                  ? "Trips whose date is in the past and haven't been loaded yet show up here."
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
                  statusColor={
                    t.status === "completed"
                      ? "#16A34A"
                      : TABS.find((x) => x.key === active)!.color
                  }
                  statusLabel={t.status === "completed" ? "completed" : active}
                  onOpen={() => router.push(`/add-trip?editId=${t.id}` as any)}
                  onCancel={active === "cancelled" ? undefined : () => onCancel(t)}
                  onDelete={active === "cancelled" ? () => onDelete(t) : undefined}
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
        label="Create New Trip"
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
          {(() => {
            const lbl = tripDateLabel(trip);
            return lbl ? (
              <View
                style={styles.datePill}
                testID={`trip-date-label-${trip.id}`}
              >
                <Text style={styles.datePillText}>{lbl}</Text>
              </View>
            ) : null;
          })()}
          <View style={[styles.statusPill, { backgroundColor: statusColor }]}>
            <Text style={styles.statusText}>{statusLabel.toUpperCase()}</Text>
          </View>
          {/* Compact ✕ cancel icon — sits immediately right of the
              status badge and runs the exact same cancel flow the old
              full-width Cancel button used (confirm dialog included). */}
          {onCancel ? (
            <Pressable
              testID={`trip-cancel-${trip.id}`}
              onPress={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              hitSlop={10}
              style={({ pressed }) => [
                styles.cancelIconBtn,
                pressed && { opacity: 0.7 },
              ]}
            >
              <Ionicons name="close" size={13} color="#B91C1C" />
            </Pressable>
          ) : null}
        </View>
      </View>
      {/* Loading → Completed → Draft progress — glanceable status of the
          in-flight trip. Renders nothing for cancelled trips. */}
      <TripStatusTimeline
        status={trip.status}
        testID={`trip-timeline-${trip.id}`}
      />
      {/* "Supplier Paid ✓  payee  date" — appears only once the
          Pay Now QR flow has marked this trip's purchase paid. */}
      <TripPaidBadge trip={trip} testID={`trip-paid-badge-${trip.id}`} />
      {/* Loading-pin → End-pin great-circle distance, hidden until
          both pins exist. */}
      <TripDistanceRow
        trip={trip}
        loadingPoints={loadingPoints}
        testID={`trip-distance-${trip.id}`}
      />
      <View style={styles.rowLine}>
        <Ionicons name="cube-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText}>{trip.materialName || "-"}</Text>
      </View>
      <View style={styles.rowLine}>
        <Ionicons name="business-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText} numberOfLines={2}>
          {trip.siteLocation || trip.siteLandmark || trip.deliveryAddress || "—"}
        </Text>
      </View>
      {(() => {
        // If we already showed a landmark/site above, also surface the
        // saved GPS delivery address on its own line (so ops see the
        // exact map-picked address, not just the free-text landmark).
        const primary = (
          trip.siteLocation ||
          trip.siteLandmark ||
          trip.deliveryAddress ||
          ""
        )
          .trim()
          .toLowerCase();
        const addr = (trip.deliveryAddress || "").trim();
        if (!addr) return null;
        if (addr.toLowerCase() === primary) return null;
        return (
          <View style={styles.rowLine}>
            <Ionicons name="home-outline" size={14} color={colors.muted} />
            <Text style={styles.rowText} numberOfLines={2}>
              {addr}
            </Text>
          </View>
        );
      })()}
      <View style={styles.rowLine}>
        <Ionicons name="calendar-outline" size={14} color={colors.muted} />
        <Text style={styles.rowText}>
          Trip Date: {formatDate(tripDateISO(trip))}
          {trip.cancelledAt
            ? `    Cancelled: ${formatDate(trip.cancelledAt)}`
            : ""}
        </Text>
      </View>
      {/* Assigned driver row — shown once a driver has been picked. */}
      {trip.driverId && trip.driverName ? (
        <View style={styles.rowLine} testID={`trip-driver-${trip.id}`}>
          <Ionicons name="person-circle-outline" size={14} color={colors.brandPrimary} />
          <Text style={styles.driverRowText}>Driver: {trip.driverName}</Text>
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
              <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
              <Text style={styles.smallPrimaryText}>{isSupplier ? "Fill Details" : "Loading"}</Text>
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
                <Text style={styles.smallPrimaryText}>{isSupplier ? "Complete" : "End Trip"}</Text>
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
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="create-outline" size={13} color={colors.brand} />
                  <Text style={styles.smallOutlineText}>Edit Loading</Text>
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
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="create-outline" size={13} color={colors.brand} />
                  <Text style={styles.smallOutlineText}>{isSupplier ? "Edit" : "Edit Delivery"}</Text>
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
                  { flexGrow: 1, flexBasis: "100%", backgroundColor: "#16A34A" },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="checkmark-done" size={14} color="#FFFFFF" />
                <Text style={styles.smallPrimaryText}>Save & Move to Draft</Text>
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
            testID={`trip-delete-${trip.id}`}
            onPress={(e) => {
              e.stopPropagation();
              onDelete?.();
            }}
            style={({ pressed }) => [
              styles.smallDelete,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="trash-outline" size={14} color="#B91C1C" />
            <Text style={styles.smallDeleteText}>Delete</Text>
          </Pressable>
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
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  tabsRow: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabsInner: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 8 },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginRight: 8,
  },
  tabLabel: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  emptyCard: { marginTop: spacing.xl, alignItems: "center", padding: spacing.lg },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 8 },
  emptyHint: { fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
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
    fontSize: 10,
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
    fontSize: 10,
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
    fontSize: 11,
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
  cancelIconBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    marginLeft: 2,
  },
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
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  smallAssignText: { color: "#1D4ED8", fontSize: 12, fontWeight: "700" },
  driverRowText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  smallDelete: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    backgroundColor: "#FEF2F2",
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  smallDeleteText: { color: "#B91C1C", fontSize: 12, fontWeight: "800" },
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
