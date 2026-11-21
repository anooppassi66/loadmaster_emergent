import { useFocusEffect, useRouter } from "expo-router";
import { formatDateTime, formatMonthYear } from "../src/dateFormat";
import { useCallback, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  formatDate,
  getAllCustomerBalances,
  getMyAdminScope,
  listAdmins,
  listMyNotifications,
  listPendingAdmins,
  listPendingPurchaseBills,
  markAllNotificationsRead,
  markNotificationRead,
  pushSystemNotification,
  updateCustomer,
} from "../src/store";
import type { CustomerBalance, SystemNotification } from "../src/store";
import type { User } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { DateField } from "../src/DateField";
import { ActionSheet } from "../src/ActionSheet";
import { useAuth } from "../src/auth";
import { useToast } from "../src/Toast";
import { colors, monoFont, radius, spacing, input } from "../src/theme";
import { usePoll, useSyncedLoader } from "../src/sync";
import { isPlanEndingSoon, summarizeSubscription } from "../src/SubscriptionManager";
import { ListSkeleton } from "../src/ListSkeleton";
import {
  currentGstMonth,
  dismissGstReminder,
  shouldShowGstReminder,
} from "../src/gstReminder";

type SortKey = "date" | "amount";

function daysUntil(iso?: string | null): number {
  if (!iso) return 9999;
  const t = new Date(iso).getTime();
  if (isNaN(t)) return 9999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffMs = t - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

function relLabel(days: number): { text: string; tone: "overdue" | "today" | "soon" | "later" } {
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, tone: "overdue" };
  if (days === 0) return { text: "Today", tone: "today" };
  if (days === 1) return { text: "Tomorrow", tone: "soon" };
  if (days <= 7) return { text: `in ${days}d`, tone: "soon" };
  return { text: `in ${days}d`, tone: "later" };
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me } = useAuth();
  const toast = useToast();
  const isSupervisor = me?.role === "supervisor";
  const [all, setAll] = useState<CustomerBalance[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("date");
  const [gstDue, setGstDue] = useState(false);
  const [gstScope, setGstScope] = useState<string | null>(null);
  const [pendingPurchaseCount, setPendingPurchaseCount] = useState(0);
  const [pendingAdmins, setPendingAdmins] = useState<User[]>([]);
  const [expiringAdmins, setExpiringAdmins] = useState<User[]>([]);
  const [inAppNotifications, setInAppNotifications] = useState<
    (SystemNotification & { isRead: boolean })[]
  >([]);
  const unreadInApp = inAppNotifications.filter((n) => !n.isRead).length;
  const [editModal, setEditModal] = useState<{
    open: boolean;
    row?: CustomerBalance;
    date: string;
    note: string;
  }>({ open: false, date: "", note: "" });
  const [snoozeSheet, setSnoozeSheet] = useState<{
    open: boolean;
    row?: CustomerBalance;
  }>({ open: false });

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const list = await getAllCustomerBalances();
    setAll(list);
    // Bill-photo reminder retired — the Add Trip form now REQUIRES a
    // bill photo at save time, so trips can never be saved without one.
    // Purchase bill (GST return) reminder — admin-only.
    if (!isSupervisor) {
      const pend = await listPendingPurchaseBills();
      // Only nudge from the 14th onward, matching the GST reminder cycle.
      const today = new Date().getDate();
      setPendingPurchaseCount(today >= 14 ? pend.length : 0);
    } else {
      setPendingPurchaseCount(0);
    }
    // Show GST reminder only to Admin / Super Admin (not supervisors)
    if (!isSupervisor) {
      const scope = await getMyAdminScope();
      setGstScope(scope);
      setGstDue(await shouldShowGstReminder(scope));
    } else {
      setGstDue(false);
    }
    // Pending admin registrations — visible to Super Admin only. Any admin
    // that self-registered via OTP and hasn't been approved yet shows up
    // here so the Super Admin can jump to Users → Pending Approvals.
    if (me?.role === "super_admin") {
      setPendingAdmins(await listPendingAdmins());
      // Admin plans ended or ending within 7 days — the same rule the
      // Home bell badge counts, so badge and page always match.
      const ads = await listAdmins();
      setExpiringAdmins(ads.filter(isPlanEndingSoon));
    } else {
      setPendingAdmins([]);
      setExpiringAdmins([]);
    }
    // System notifications (draft trip pings for admins, follow-up
    // cleared alerts for supervisors, etc.)
    // Read + unread (read ones stay in a light style for 30 days).
    setInAppNotifications(await listMyNotifications());
    setFirstLoadDone(true);
  }, [isSupervisor, me?.role]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);
  // This screen lives outside the tabs → run its own background pull so
  // deletes/edits from other devices (e.g. a driver deleting an expense)
  // reach an already-open screen.
  usePoll(10000);

  const flagged = useMemo(() => {
    const list = all.filter((cb) => cb.customer.followUp);
    if (sortBy === "amount") {
      return [...list].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    }
    // by nearest date (overdue first)
    return [...list].sort(
      (a, b) => daysUntil(a.customer.followUpAt) - daysUntil(b.customer.followUpAt),
    );
  }, [all, sortBy]);

  const stats = useMemo(() => {
    let overdue = 0;
    let today = 0;
    let upcoming = 0;
    let totalPending = 0;
    for (const cb of flagged) {
      const d = daysUntil(cb.customer.followUpAt);
      if (d < 0) overdue += 1;
      else if (d === 0) today += 1;
      else upcoming += 1;
      if (cb.net > 0) totalPending += cb.net;
    }
    return { overdue, today, upcoming, totalPending, count: flagged.length };
  }, [flagged]);

  // Whether ANY reminder card is currently visible above the follow-up list.
  // When true and there are no flagged customers, we skip the giant
  // "No follow-ups yet" empty state so the visible cards make it obvious
  // that the badge count is legitimate.
  const hasReminderCards =
    pendingAdmins.length > 0 ||
    expiringAdmins.length > 0 ||
    pendingPurchaseCount > 0 ||
    inAppNotifications.length > 0 ||
    gstDue;

  const onClear = async (id: string) => {
    // Remember the customer + who flagged them BEFORE we clear fields.
    const cust = all.find((cb) => cb.customer.id === id)?.customer;
    const flaggedBy = cust?.followUpByUserId || null;
    await updateCustomer(id, {
      followUp: false,
      followUpAt: null,
      followUpNote: "",
      followUpByUserId: null,
    });
    // Ping the specific supervisor who flagged this customer. If none
    // is recorded (legacy follow-ups), fall back to pinging every
    // supervisor in the tenant so the message still surfaces.
    if (!isSupervisor && cust) {
      try {
        await pushSystemNotification({
          kind: "followup_cleared",
          title: "Follow-up cleared",
          body: `${me?.name || "Admin"} cleared the follow-up flag on ${cust.name}`,
          href: `/customer/${cust.id}`,
          targetRole: flaggedBy ? null : "supervisor",
          targetUserId: flaggedBy || null,
          excludeUserIds: me?.id ? [me.id] : undefined,
        });
      } catch {
        /* best-effort */
      }
    }
    await load();
  };

  const onDismissInAppNotification = async (id: string) => {
    await markNotificationRead(id);
    await load();
  };

  /**
   * Push a follow-up's reminder date out by `days` without clearing
   * the flag. Preserves the existing note and appends " (snoozed)" so
   * the admin can see the timeline at a glance.
   */
  const snoozeCustomer = useCallback(
    async (customerId: string, days: number, label: string) => {
      const cust = all.find((cb) => cb.customer.id === customerId)?.customer;
      if (!cust) return;
      const base = new Date();
      base.setHours(9, 0, 0, 0); // reset to 9am for cleaner timestamps
      base.setDate(base.getDate() + days);
      const iso = base.toISOString();
      const prevNote = (cust.followUpNote || "").trim();
      const marker = "(snoozed)";
      // Avoid stacking "(snoozed) (snoozed) (snoozed)" on repeated snoozes.
      const nextNote = prevNote
        ? prevNote.endsWith(marker)
          ? prevNote
          : `${prevNote} ${marker}`
        : marker;
      await updateCustomer(customerId, {
        followUp: true,
        followUpAt: iso,
        followUpNote: nextNote,
      });
      await load();
      setSnoozeSheet({ open: false });
      toast.success(`Snoozed to ${label}`);
    },
    [all, load, toast],
  );

  const onClearAllInApp = async () => {
    await markAllNotificationsRead();
    await load();
  };

  const openEditModal = (row: CustomerBalance) => {
    let d = row.customer.followUpAt || new Date().toISOString();
    const dt = new Date(d);
    const dd = String(dt.getDate()).padStart(2, "0");
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const yyyy = dt.getFullYear();
    setEditModal({
      open: true,
      row,
      date: `${dd}-${mm}-${yyyy}`,
      note: row.customer.followUpNote || "",
    });
  };

  const onSaveEdit = async () => {
    if (!editModal.row) return;
    const m = editModal.date.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    let iso = new Date().toISOString();
    if (m) {
      const d = new Date(
        parseInt(m[3], 10),
        parseInt(m[2], 10) - 1,
        parseInt(m[1], 10),
      );
      if (!isNaN(d.getTime())) iso = d.toISOString();
    }
    await updateCustomer(editModal.row.customer.id, {
      followUp: true,
      followUpAt: iso,
      followUpNote: editModal.note.trim() || undefined,
    });
    setEditModal({ open: false, date: "", note: "" });
    await load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Notifications"
        subtitle={
          stats.count > 0
            ? `${stats.count} customer${stats.count === 1 ? "" : "s"} flagged`
            : hasReminderCards
              ? "System reminders below"
              : "All caught up"
        }
        fallbackHref="/(tabs)"
      />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {/* Badge legend — teaches new admins what the colored bell
            badges on Home mean at a glance. Hidden once there is
            literally nothing to remind about, to keep the empty state
            clean. */}
        {hasReminderCards || stats.count > 0 ? (
          <View style={styles.legendRow} testID="notif-badge-legend">
            <View style={[styles.legendDot, styles.legendDotAmber]} />
            <Text style={styles.legendText}>Follow-ups</Text>
            <View style={[styles.legendDot, styles.legendDotRed]} />
            <Text style={styles.legendText}>
              {me?.role === "super_admin" ? "GST  Bills  Approvals  Plans" : "GST  Bills  Approvals"}
            </Text>
          </View>
        ) : null}

        {/* In-app notifications (draft trip pings, follow-up cleared, etc.) */}
        {inAppNotifications.length > 0 ? (
          <View style={styles.inAppSection} testID="notif-inapp-section">
            <View style={styles.inAppHeader}>
              <Text style={styles.inAppHeaderText}>
                {unreadInApp === 0
                  ? "Updates  all read"
                  : unreadInApp === 1
                    ? "1 new update"
                    : `${unreadInApp} new updates`}
              </Text>
              {unreadInApp > 0 ? (
                <Pressable
                  testID="inapp-clear-all"
                  onPress={onClearAllInApp}
                  hitSlop={6}
                >
                  <Text style={styles.inAppClearAll}>Mark all read</Text>
                </Pressable>
              ) : null}
            </View>
            {inAppNotifications.slice(0, 20).map((n) => {
              const emoji =
                n.kind === "draft_trip_created"
                  ? "📄"
                  : n.kind === "new_order_created"
                    ? "📦"
                    : n.kind === "new_trip_created"
                      ? "🚚"
                      : n.kind === "driver_expense_added"
                        ? "💸"
                        : "✅";
              return (
                <View
                  key={n.id}
                  style={[
                    styles.inAppCard,
                    !n.isRead && n.kind === "draft_trip_created" && styles.inAppCardDraft,
                    !n.isRead && n.kind === "new_order_created" && styles.inAppCardDraft,
                    !n.isRead && n.kind === "new_trip_created" && styles.inAppCardDraft,
                    !n.isRead && n.kind === "followup_cleared" && styles.inAppCardResolved,
                    !n.isRead && n.kind === "driver_expense_added" && styles.inAppCardExpense,
                    n.isRead && styles.inAppCardRead,
                  ]}
                  testID={`inapp-notif-${n.id}`}
                >
                  <Pressable
                    onPress={async () => {
                      if (!n.isRead) await markNotificationRead(n.id);
                      if (n.href) router.push(n.href as any);
                      else await load();
                    }}
                    style={({ pressed }) => [
                      styles.inAppCardBody,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Text style={[styles.inAppTitle, n.isRead && styles.inAppTitleRead]}>
                      {emoji} {n.title}
                    </Text>
                    <Text style={[styles.inAppBody, n.isRead && { color: colors.muted }]}>{n.body}</Text>
                    <Text style={styles.inAppTime}>
                      {formatDateTime(n.createdAt)}
                    </Text>
                  </Pressable>
                  {n.isRead ? null : (
                    <Pressable
                      onPress={() => onDismissInAppNotification(n.id)}
                      hitSlop={10}
                      testID={`inapp-dismiss-${n.id}`}
                      accessibilityLabel="Mark as read"
                      style={styles.inAppDismiss}
                    >
                      <View style={styles.inAppUnreadDot} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        ) : null}

        {pendingAdmins.length > 0 ? (
          <Pressable
            testID="pending-admins-notif-card"
            onPress={() => router.push("/users")}
            style={({ pressed }) => [
              styles.pendingAdminCard,
              pressed && { opacity: 0.9 },
            ]}
          >
            <View style={styles.pendingAdminIcon}>
              <Ionicons name="person-add" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.pendingAdminHeaderRow}>
                <Text style={styles.pendingAdminTitle}>
                  New Admin Registration
                  {pendingAdmins.length > 1 ? "s" : ""}
                </Text>
                <View style={styles.pendingAdminCountPill}>
                  <Text style={styles.pendingAdminCountText}>
                    {pendingAdmins.length}
                  </Text>
                </View>
              </View>
              <Text style={styles.pendingAdminSub}>
                {pendingAdmins.length === 1
                  ? `${pendingAdmins[0].name} verified their email and is waiting for approval.`
                  : `${pendingAdmins.length} admins are waiting for your approval.`}
              </Text>
              <Text style={styles.pendingAdminMeta}>
                Tap to review and Activate / Reject →
              </Text>
            </View>
          </Pressable>
        ) : null}
        {expiringAdmins.length > 0 ? (
          <Pressable
            testID="plan-expiry-notif-card"
            onPress={() => router.push("/users")}
            style={({ pressed }) => [styles.pendingAdminCard, pressed && { opacity: 0.9 }]}
          >
            <View style={[styles.pendingAdminIcon, { backgroundColor: "#D97706" }]}>
              <Ionicons name="alarm" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.pendingAdminHeaderRow}>
                <Text style={styles.pendingAdminTitle}>Plans Ending</Text>
                <View style={styles.pendingAdminCountPill}>
                  <Text style={styles.pendingAdminCountText}>{expiringAdmins.length}</Text>
                </View>
              </View>
              {expiringAdmins.slice(0, 4).map((a) => {
                const s = summarizeSubscription(a);
                return (
                  <Text key={a.id} style={styles.pendingAdminSub}>
                    {a.name}
                    {a.businessName ? ` (${a.businessName})` : ""} —{" "}
                    {s.status === "expired"
                      ? "plan ended"
                      : (s.remainingDays ?? 0) <= 0
                        ? "ends today"
                        : `ends in ${s.remainingDays} day${s.remainingDays === 1 ? "" : "s"}`}
                  </Text>
                );
              })}
              {expiringAdmins.length > 4 ? (
                <Text style={styles.pendingAdminSub}>+{expiringAdmins.length - 4} more</Text>
              ) : null}
              <Text style={styles.pendingAdminMeta}>Tap to renew or extend →</Text>
            </View>
          </Pressable>
        ) : null}
        {pendingPurchaseCount > 0 ? (
          <Pressable
            testID="purchase-bill-reminder-card"
            onPress={() => router.push("/purchase-bills")}
            style={({ pressed }) => [
              styles.pbCard,
              pressed && { opacity: 0.9 },
            ]}
          >
            <View style={styles.pbIcon}>
              <Ionicons name="receipt" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pbTitle}>Purchase Bill Reminder</Text>
              <Text style={styles.pbSub}>
                You have purchase bills pending for return verification.
              </Text>
              <Text style={styles.pbMeta}>
                {pendingPurchaseCount} pending  Tap to open →
              </Text>
            </View>
          </Pressable>
        ) : null}

        {gstDue ? (
          <Pressable
            testID="gst-reminder-card"
            onPress={() => router.push("/gst-pending")}
            style={({ pressed }) => [
              styles.gstCard,
              pressed && { opacity: 0.9 },
            ]}
          >
            <View style={styles.gstIcon}>
              <Ionicons name="calendar" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.gstTitle}>GST Reminder</Text>
              <Text style={styles.gstSub}>
                Please check pending purchase invoices in GSTR-2B and verify
                GST credit.
              </Text>
              <Text style={styles.gstMeta}>
                For {formatMonthYear(currentGstMonth() + "-01")}  Tap to open
              </Text>
            </View>
            <Pressable
              testID="gst-dismiss"
              onPress={async (e) => {
                e.stopPropagation?.();
                await dismissGstReminder(gstScope);
                setGstDue(false);
              }}
              hitSlop={12}
              style={styles.gstClose}
            >
              <Ionicons name="close" size={16} color="#FFFFFF" />
            </Pressable>
          </Pressable>
        ) : null}

        {/* Summary stats — only when at least one customer is flagged */}
        {flagged.length > 0 ? (
          <View style={styles.statsGrid}>
            <View style={[styles.statCard, { backgroundColor: "#FEE2E2" }]}>
              <Text style={[styles.statValue, { color: "#B91C1C" }]}>
                {stats.overdue}
              </Text>
              <Text style={[styles.statLabel, { color: "#B91C1C" }]}>Overdue</Text>
            </View>
            <View style={[styles.statCard, { backgroundColor: "#FEF3C7" }]}>
              <Text style={[styles.statValue, { color: "#B45309" }]}>
                {stats.today}
              </Text>
              <Text style={[styles.statLabel, { color: "#B45309" }]}>Today</Text>
            </View>
            <View style={[styles.statCard, { backgroundColor: "#DBEAFE" }]}>
              <Text style={[styles.statValue, { color: "#1E3A8A" }]}>
                {stats.upcoming}
              </Text>
              <Text style={[styles.statLabel, { color: "#1E3A8A" }]}>Upcoming</Text>
            </View>
          </View>
        ) : null}

        {stats.totalPending > 0 ? (
          <View style={styles.pendingCard}>
            <View>
              <Text style={styles.pendingLabel}>TOTAL PENDING</Text>
              <Text style={styles.pendingSub}>
                Across all flagged customers
              </Text>
            </View>
            <Text style={styles.pendingValue}>
              {formatCurrency(stats.totalPending)}
            </Text>
          </View>
        ) : null}

        {/* Sort toggle */}
        {flagged.length > 0 ? (
          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>Sort by</Text>
            <View style={styles.sortToggle}>
              <Pressable
                testID="sort-date"
                onPress={() => setSortBy("date")}
                style={[
                  styles.sortBtn,
                  sortBy === "date" && styles.sortBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sortBtnText,
                    sortBy === "date" && styles.sortBtnTextActive,
                  ]}
                >
                  Nearest date
                </Text>
              </Pressable>
              <Pressable
                testID="sort-amount"
                onPress={() => setSortBy("amount")}
                style={[
                  styles.sortBtn,
                  sortBy === "amount" && styles.sortBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sortBtnText,
                    sortBy === "amount" && styles.sortBtnTextActive,
                  ]}
                >
                  Biggest balance
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* List */}
        {/* Skeleton while the first fetch runs — the empty states only
            appear after the load confirms nothing is flagged. */}
        {!firstLoadDone && flagged.length === 0 ? (
          <ListSkeleton rows={3} />
        ) : flagged.length === 0 ? (
          hasReminderCards ? (
            <View style={styles.inlineEmpty} testID="notif-inline-empty">
              <Ionicons
                name="notifications-off-outline"
                size={14}
                color={colors.muted}
              />
              <Text style={styles.inlineEmptyText}>
                No customer follow-ups flagged
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name="notifications-off-outline"
                  size={36}
                  color={colors.muted}
                />
              </View>
              <Text style={styles.emptyTitle}>You&apos;re all caught up</Text>
              <Text style={styles.emptyText}>
                No follow-ups or reminders right now. Mark a customer for
                follow-up from the 3-dot menu on their ledger and they will
                appear here.
              </Text>
              <Pressable
                testID="empty-back-home"
                onPress={() => router.replace("/(tabs)")}
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>Back to Home</Text>
              </Pressable>
            </View>
          )
        ) : (
          <View style={styles.listWrap}>
            {flagged.map((cb) => {
              const d = daysUntil(cb.customer.followUpAt);
              const rel = relLabel(d);
              const chipBg =
                rel.tone === "overdue"
                  ? "#FEE2E2"
                  : rel.tone === "today"
                    ? "#FEF3C7"
                    : rel.tone === "soon"
                      ? "#DBEAFE"
                      : colors.surfaceSecondary;
              const chipFg =
                rel.tone === "overdue"
                  ? "#B91C1C"
                  : rel.tone === "today"
                    ? "#B45309"
                    : rel.tone === "soon"
                      ? "#1E3A8A"
                      : colors.muted;
              return (
                <Pressable
                  key={cb.customer.id}
                  testID={`followup-row-${cb.customer.id}`}
                  onPress={() =>
                    isSupervisor
                      ? openEditModal(cb)
                      : router.push(`/customer/${cb.customer.id}`)
                  }
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.rowTop}>
                    <View style={styles.bellWrap}>
                      <Ionicons
                        name="notifications"
                        size={16}
                        color="#B45309"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name} numberOfLines={1}>
                        {cb.customer.name}
                      </Text>
                      <Text style={styles.phone} numberOfLines={1}>
                        {cb.customer.phone || "No phone"}
                      </Text>
                    </View>
                    <View
                      style={[styles.relChip, { backgroundColor: chipBg }]}
                    >
                      <Text style={[styles.relChipText, { color: chipFg }]}>
                        {rel.text}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rowMid}>
                    <Ionicons
                      name="calendar-outline"
                      size={13}
                      color={colors.muted}
                    />
                    <Text style={styles.dateText}>
                      {cb.customer.followUpAt
                        ? formatDate(cb.customer.followUpAt.slice(0, 10))
                        : "—"}
                    </Text>
                    {cb.customer.followUpNote ? (
                      <Text style={styles.noteText} numberOfLines={1}>
                         {cb.customer.followUpNote}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.rowBottom}>
                    <View style={styles.balancePill}>
                      <Text
                        style={[
                          styles.balanceLabel,
                          {
                            color:
                              cb.net >= 0 ? colors.error : colors.success,
                          },
                        ]}
                      >
                        {cb.net >= 0 ? "WILL GIVE" : "ADVANCE"}
                      </Text>
                      <Text
                        style={[
                          styles.balanceValue,
                          {
                            color:
                              cb.net >= 0 ? colors.error : colors.success,
                          },
                        ]}
                      >
                        {formatCurrency(Math.abs(cb.net))}
                      </Text>
                    </View>
                    <View style={styles.actionsRow}>
                      {cb.customer.phone ? (
                        <Pressable
                          testID={`row-call-${cb.customer.id}`}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            Linking.openURL(`tel:${cb.customer.phone}`);
                          }}
                          hitSlop={6}
                          style={styles.actionBtn}
                        >
                          <Ionicons name="call" size={16} color="#16A34A" />
                        </Pressable>
                      ) : null}
                      {!isSupervisor ? (
                        <Pressable
                          testID={`row-snooze-${cb.customer.id}`}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            setSnoozeSheet({ open: true, row: cb });
                          }}
                          hitSlop={6}
                          style={styles.actionBtn}
                        >
                          <Ionicons
                            name="alarm-outline"
                            size={16}
                            color="#B45309"
                          />
                        </Pressable>
                      ) : null}
                      <Pressable
                        testID={`row-clear-${cb.customer.id}`}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          onClear(cb.customer.id);
                        }}
                        hitSlop={6}
                        style={[styles.actionBtn, styles.actionBtnDanger]}
                      >
                        <Ionicons
                          name="checkmark"
                          size={16}
                          color={colors.muted}
                        />
                      </Pressable>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Snooze follow-up sheet (Admin/Super Admin). Bumps the reminder
          date without clearing the flag so the customer stays in the
          list, just tucked further down the schedule. */}
      <ActionSheet
        testID="notif-snooze-sheet"
        visible={snoozeSheet.open}
        onClose={() => setSnoozeSheet({ open: false })}
        title="Snooze follow-up"
        subtitle={
          snoozeSheet.row
            ? `${snoozeSheet.row.customer.name} — keeps the flag, pushes the date`
            : undefined
        }
        actions={[
          {
            key: "1d",
            label: "Tomorrow (+1 day)",
            icon: "🌅",
            testID: "snooze-1d",
            onPress: () => {
              if (snoozeSheet.row)
                snoozeCustomer(
                  snoozeSheet.row.customer.id,
                  1,
                  "tomorrow",
                );
            },
          },
          {
            key: "3d",
            label: "In 3 days",
            icon: "📅",
            testID: "snooze-3d",
            onPress: () => {
              if (snoozeSheet.row)
                snoozeCustomer(
                  snoozeSheet.row.customer.id,
                  3,
                  "in 3 days",
                );
            },
          },
          {
            key: "1w",
            label: "Next week (+7 days)",
            icon: "🗓",
            testID: "snooze-1w",
            onPress: () => {
              if (snoozeSheet.row)
                snoozeCustomer(
                  snoozeSheet.row.customer.id,
                  7,
                  "next week",
                );
            },
          },
          {
            key: "pick",
            label: "Pick a date…",
            icon: "✏️",
            tone: "brand",
            testID: "snooze-pick",
            onPress: () => {
              const row = snoozeSheet.row;
              setSnoozeSheet({ open: false });
              if (row) openEditModal(row);
            },
          },
        ]}
      />

      {/* Edit follow-up modal (for supervisor use) */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={editModal.open}
        transparent
        animationType="fade"
        onRequestClose={() =>
          setEditModal({ open: false, date: "", note: "" })
        }
      >
        <Pressable
          testID="notif-edit-backdrop"
          onPress={() =>
            setEditModal({ open: false, date: "", note: "" })
          }
          style={styles.modalBackdrop}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={styles.modalCard}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <Ionicons name="notifications" size={20} color="#B45309" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Edit Follow-up</Text>
                <Text style={styles.modalSub}>
                  {editModal.row?.customer.name || "Customer"}
                </Text>
              </View>
            </View>

            <DateField
              testID="notif-edit-date"
              label="Follow-up on"
              value={editModal.date}
              onChange={(v) =>
                setEditModal((prev) => ({ ...prev, date: v }))
              }
            />

            <View style={{ marginBottom: spacing.md }}>
              <Text style={styles.modalLabel}>Note (optional)</Text>
              <TextInput
                testID="notif-edit-note"
                value={editModal.note}
                onChangeText={(v) =>
                  setEditModal((prev) => ({ ...prev, note: v }))
                }
                placeholder='e.g. "Promised Friday"'
                placeholderTextColor={colors.muted}
                style={styles.modalInput}
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                testID="notif-edit-cancel"
                onPress={() =>
                  setEditModal({ open: false, date: "", note: "" })
                }
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="notif-edit-save"
                onPress={onSaveEdit}
                style={[styles.modalBtn, styles.modalBtnPrimary]}
              >
                <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                <Text style={styles.modalBtnPrimaryText}>Save</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  pendingAdminCard: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    // Deep blue like the brand hero — high-contrast so it's unmistakable
    // when the Super Admin lands here.
    backgroundColor: colors.brand,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignSelf: "flex-start",
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendDotAmber: { backgroundColor: "#D97706" },
  legendDotRed: { backgroundColor: "#DC2626" },
  legendText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    marginRight: 6,
  },
  inAppSection: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  inAppHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xs,
    paddingHorizontal: 2,
    flexWrap: "nowrap",
  },
  inAppHeaderText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  inAppClearAll: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.3,
    textDecorationLine: "underline",
  },
  inAppCard: {
    position: "relative",
    paddingLeft: spacing.md,
    paddingRight: 40,
    paddingVertical: spacing.md - 2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
  },
  inAppCardBody: {
    flexShrink: 1,
  },
  inAppCardDraft: {
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
  },
  inAppCardResolved: {
    borderColor: "#86EFAC",
    backgroundColor: "#F0FDF4",
  },
  inAppCardExpense: {
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  inAppCardRead: {
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    opacity: 0.75,
  },
  inAppTitleRead: { fontWeight: "600", color: colors.onSurfaceSecondary },
  inAppTime: { fontSize: 10.5, color: colors.muted, marginTop: 4 },
  inAppUnreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.brand,
  },
  inAppIcon: {
    // Kept for backwards-compatibility with old references. The flat
    // layout no longer renders an icon container.
    width: 0,
    height: 0,
  },
  inAppTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 2,
  },
  inAppBody: {
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    lineHeight: 15,
  },
  inAppDismiss: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  pendingAdminIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingAdminHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  pendingAdminTitle: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    marginBottom: 2,
  },
  pendingAdminCountPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: "#FBBF24",
    alignItems: "center",
    justifyContent: "center",
  },
  pendingAdminCountText: {
    color: "#78350F",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  pendingAdminSub: {
    color: "rgba(255,255,255,0.92)",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  pendingAdminMeta: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 11,
    marginTop: 6,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  pbCard: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: "#7C2D12",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
  pbIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#EA580C",
    alignItems: "center",
    justifyContent: "center",
  },
  pbTitle: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    marginBottom: 2,
  },
  pbSub: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 12,
    lineHeight: 17,
  },
  pbMeta: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 11,
    marginTop: 6,
    fontWeight: "800",
    letterSpacing: 0.4,
  },

  gstCard: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: "#0F172A",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
  gstIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#0EA5E9",
    alignItems: "center",
    justifyContent: "center",
  },
  gstTitle: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    marginBottom: 2,
  },
  gstSub: {
    color: "rgba(255,255,255,0.86)",
    fontSize: 12,
    lineHeight: 17,
  },
  gstMeta: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 11,
    marginTop: 6,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  gstClose: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  statsGrid: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  statCard: {
    flex: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "900",
  },
  statLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },
  pendingCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pendingLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  pendingSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  pendingValue: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    color: colors.error,
  },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  sortLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sortToggle: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.pill,
    padding: 3,
  },
  sortBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: "center",
    borderRadius: radius.pill,
  },
  sortBtnActive: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  sortBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
  },
  sortBtnTextActive: {
    color: colors.brand,
  },
  listWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  row: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  bellWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phone: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
    marginTop: 2,
  },
  relChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  relChipText: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  rowMid: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 34 + spacing.sm,
  },
  dateText: {
    fontSize: 12,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
  },
  rowBottom: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: 34 + spacing.sm,
  },
  balancePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  balanceLabel: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  balanceValue: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "900",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 6,
  },
  actionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnDanger: {
    backgroundColor: colors.surfaceSecondary,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    marginTop: spacing.lg,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: spacing.xs,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: "center",
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
  inlineEmpty: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: spacing.md,
    marginHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: "dashed",
  },
  inlineEmptyText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  modalIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  modalSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.xs + 2,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: input.radius,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    minHeight: input.height,
    fontSize: 15,
    color: colors.onSurface,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  modalBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  modalBtnGhost: {
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalBtnGhostText: {
    color: colors.onSurfaceSecondary,
    fontSize: 14,
    fontWeight: "800",
  },
  modalBtnPrimary: {
    backgroundColor: "#B45309",
  },
  modalBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
});
