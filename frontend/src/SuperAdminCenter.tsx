import { useLoadingPopup } from "./globalLoading";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing, type } from "./theme";
import { Button, Field } from "./ui";
import { updateUser } from "./store";
import type { Payment, Trip, User } from "./types";
import { pickAvatarColor } from "./CustomerCard";
import {
  SubscriptionManager,
  summarizeSubscription,
} from "./SubscriptionManager";
import { SuperAdminInsights, SuperAdminQuickSections } from "./SuperAdminInsights";
import { useToast } from "./Toast";
import { PlatformRevenueCard } from "./PlatformRevenueCard";

/**
 * Super Admin Command Center — rendered at the top of Home for the
 * super_admin role only. Puts the three platform-level jobs in one
 * place so they stop hiding behind the bell badge / Users page:
 *
 *   1. Pending Approvals  — new Admin registrations with inline
 *      Activate (via the shared SubscriptionManager plan picker) and
 *      Reject (reason modal, same flow as Manage → Users).
 *   2. Subscriptions      — admins whose plan is expired or expires
 *      within 7 days. Row tap opens Manage → Users.
 *   3. Tenants            — every admin with plan, days left and this
 *      month's trip count. Row tap switches the active tenant (same
 *      as the "Managing" pill); footer resets to All Tenants.
 *
 * No new design language: shared Card-style containers, theme `type`
 * scale, shared Button/Field, Ionicons — same as every other page.
 */
export function SuperAdminCenter({
  admins,
  pendingAdmins,
  trips,
  activeTenant,
  dashboardMode = false,
  supervisorCount,
  payments,
  users,
  outstanding,
  onSwitchTenant,
  onViewAllTenants,
  onChanged,
}: {
  admins: User[];
  pendingAdmins: User[];
  trips: Trip[];
  activeTenant: string | null;
  /** True while Home is in "Super Admin Dashboard" mode. */
  dashboardMode?: boolean;
  supervisorCount: number;
  payments: Payment[];
  users: User[];
  outstanding: number;
  onSwitchTenant: (id: string | null) => void;
  onViewAllTenants: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [activateUser, setActivateUser] = useState<User | null>(null);
  const [reject, setReject] = useState<{
    user: User;
    reason: string;
    busy: boolean;
  } | null>(null);
  useLoadingPopup(reject?.busy, "Rejecting...");

  // Trips per tenant for the current calendar month.
  const tripsThisMonth = useMemo(() => {
    const now = new Date();
    const m = now.getMonth();
    const y = now.getFullYear();
    const map: Record<string, number> = {};
    for (const t of trips) {
      if (!t.adminId) continue;
      const d = new Date(t.date);
      if (!isNaN(d.getTime()) && d.getMonth() === m && d.getFullYear() === y) {
        map[t.adminId] = (map[t.adminId] || 0) + 1;
      }
    }
    return map;
  }, [trips]);

  // Expired plans first, then plans expiring within 7 days (soonest first).
  const expiring = useMemo(
    () =>
      admins
        .map((a) => ({ a, s: summarizeSubscription(a) }))
        .filter(
          ({ s }) =>
            s.status === "expired" ||
            (s.status === "active" && (s.remainingDays ?? 99) <= 7),
        )
        .sort((x, y) => (x.s.remainingDays ?? 0) - (y.s.remainingDays ?? 0)),
    [admins],
  );
  const hasExpiredPlan = expiring.some((e) => e.s.status === "expired");

  const confirmReject = async () => {
    if (!reject) return;
    const reason = reject.reason.trim();
    if (!reason) {
      toast.show("Please type a short reason", "error");
      return;
    }
    setReject((r) => (r ? { ...r, busy: true } : r));
    try {
      // Same soft-reject as Manage → Users: record kept for audit,
      // sign-in blocked, reason surfaced on their next login attempt.
      await updateUser(reject.user.id, {
        status: "rejected",
        disabled: true,
        rejectionReason: reason,
      } as any);
      toast.show(`${reject.user.name} rejected`);
      setReject(null);
      await onChanged();
    } catch (e: any) {
      toast.show(e?.message || "Could not reject", "error");
      setReject((r) => (r ? { ...r, busy: false } : r));
    }
  };

  return (
    <View style={s.wrap} testID="super-admin-center">
      {/* Section header */}
      <View style={s.headRow}>
        <Ionicons
          name="shield-checkmark"
          size={16}
          color={colors.brandPrimary}
        />
        <Text style={s.headTitle}>SUPER ADMIN</Text>
      </View>

      {/* Order (client rule): Tenants/Supervisors/Pending stats →
          Quick Sections → Subscriptions → Subscription Income, then the
          rest of the dashboard. */}
      <View style={s.statsRow}>
        <View style={s.statCard} testID="sa-stat-tenants">
          <Ionicons
            name="business-outline"
            size={16}
            color={colors.brandPrimary}
          />
          <Text style={s.statValue}>{admins.length}</Text>
          <Text style={s.statLabel}>Tenants</Text>
        </View>
        <View style={s.statCard} testID="sa-stat-supervisors">
          <Ionicons
            name="people-outline"
            size={16}
            color={colors.brandPrimary}
          />
          <Text style={s.statValue}>{supervisorCount}</Text>
          <Text style={s.statLabel}>Supervisors</Text>
        </View>
        <View
          style={[
            s.statCard,
            pendingAdmins.length > 0 && s.statCardAlert,
          ]}
          testID="sa-stat-pending"
        >
          <Ionicons
            name="hourglass-outline"
            size={16}
            color={
              pendingAdmins.length > 0 ? "#B45309" : colors.brandPrimary
            }
          />
          <Text
            style={[
              s.statValue,
              pendingAdmins.length > 0 && { color: "#B45309" },
            ]}
          >
            {pendingAdmins.length}
          </Text>
          <Text style={s.statLabel}>Pending</Text>
        </View>
      </View>

      <SuperAdminQuickSections />

      {/* Subscriptions expiring / expired */}
      {expiring.length > 0 ? (
        <View style={s.card} testID="sa-expiring-card">
          <View style={s.cardHeadRow}>
            <View style={s.cardHeadLeft}>
              <Ionicons
                name="card-outline"
                size={15}
                color={colors.brandPrimary}
              />
              <Text style={s.cardTitle}>Subscriptions</Text>
            </View>
            <Pressable
              testID="sa-expiring-viewall"
              onPress={() =>
                expiring.length === 1
                  ? router.push(`/admin-subscription/${expiring[0].a.id}` as any)
                  : router.push("/users")
              }
              hitSlop={14}
            >
              <Text style={s.linkText}>{expiring.length === 1 ? "Manage" : "View All"}</Text>
            </Pressable>
          </View>
          {expiring.map(({ a, s: sub }) => (
            <Pressable
              key={a.id}
              testID={`sa-expiring-${a.id}`}
              onPress={() => router.push(`/admin-subscription/${a.id}` as any)}
              style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle} numberOfLines={1}>
                  {a.name}
                </Text>
                <Text style={s.rowMeta} numberOfLines={1}>
                  {sub.planLabel}
                  {sub.expiresAt
                    ? `  ends ${sub.expiresAt.slice(8, 10)}/${sub.expiresAt.slice(5, 7)}/${sub.expiresAt.slice(0, 4)}`
                    : ""}
                </Text>
              </View>
              <View
                style={[
                  s.statusPill,
                  sub.status === "expired" ? s.pillRed : s.pillAmber,
                ]}
              >
                <Text
                  style={[
                    s.statusPillText,
                    sub.status === "expired"
                      ? s.pillRedText
                      : s.pillAmberText,
                  ]}
                >
                  {sub.status === "expired"
                    ? "Expired"
                    : `${sub.remainingDays}d left`}
                </Text>
              </View>
              <View style={s.manageChip} testID={`sa-expiring-manage-${a.id}`}>
                <Text style={s.manageChipText}>Manage</Text>
                <Ionicons name="chevron-forward" size={13} color={colors.brandPrimary} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      <PlatformRevenueCard refreshKey={admins.length} />

      {/* Subscription Plans management entry (Super Admin only). */}
      <Pressable
        testID="sa-sub-plans"
        onPress={() => router.push("/subscription-plans" as any)}
        style={({ pressed }) => [s.plansEntry, pressed && { opacity: 0.9 }]}
      >
        <Ionicons name="pricetags-outline" size={18} color={colors.brandPrimary} />
        <View style={{ flex: 1 }}>
          <Text style={s.plansEntryTitle}>Subscription Plans</Text>
          <Text style={s.plansEntryHint}>Add, edit prices, show or hide plans</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.brandPrimary} />
      </Pressable>

      {/* Expiry reminder banner — pinned to the top of the Command Center
          a few days (≤7) before any tenant's plan ends, or when one has
          already expired. Tap jumps to Manage → Users to renew. */}
      {expiring.length > 0 ? (
        <Pressable
          testID="sa-expiry-reminder"
          onPress={() => router.push("/users")}
          style={({ pressed }) => [
            s.reminder,
            hasExpiredPlan ? s.reminderRed : s.reminderAmber,
            pressed && { opacity: 0.9 },
          ]}
        >
          <Ionicons
            name="alarm"
            size={18}
            color={hasExpiredPlan ? colors.error : "#B45309"}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={[
                s.reminderTitle,
                { color: hasExpiredPlan ? colors.error : "#B45309" },
              ]}
            >
              {hasExpiredPlan
                ? "Plan expired — renewal needed"
                : "Plans expiring soon"}
            </Text>
            <Text style={s.reminderText} numberOfLines={2}>
              {expiring
                .map(
                  ({ a, s: sub }) =>
                    `${a.name} (${
                      sub.status === "expired"
                        ? "expired"
                        : `${sub.remainingDays}d left`
                    })`,
                )
                .join("   ")}
            </Text>
          </View>
          <Text style={s.reminderAction}>Review</Text>
        </Pressable>
      ) : null}

      {/* 1 ─ Pending approvals (top 2; full queue lives in Users) */}
      {pendingAdmins.length > 0 ? (
        <View style={[s.card, s.cardAmber]} testID="sa-pending-card">
          <View style={s.cardHeadRow}>
            <View style={s.cardHeadLeft}>
              <Ionicons
                name="person-add-outline"
                size={15}
                color="#B45309"
              />
              <Text style={s.cardTitle}>Pending Approvals</Text>
            </View>
            <View style={s.countPill}>
              <Text style={s.countPillText}>{pendingAdmins.length}</Text>
            </View>
          </View>
          <Text style={s.cardHint}>
            New Admins verified their email — activate with a plan or reject.
          </Text>
          {pendingAdmins.slice(0, 2).map((u) => {
            const av = pickAvatarColor(u.name || u.phone);
            return (
              <View key={u.id} style={s.approvalCard} testID={`sa-pending-${u.id}`}>
                <View style={s.approvalInfo}>
                  <View style={[s.avatar, { backgroundColor: av.bg }]}>
                    <Text style={[s.avatarText, { color: av.fg }]}>
                      {(u.name || "?").charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {u.name}
                    </Text>
                    <Text style={s.rowMeta} numberOfLines={1}>
                      {[u.businessName, u.phone].filter(Boolean).join("  ")}
                    </Text>
                    {u.requestedPlanName ? (
                      <Text style={[s.rowMeta, { color: colors.brandPrimary, fontWeight: "700" }]} numberOfLines={1}>
                        Plan: {u.requestedPlanName}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <View style={s.approvalActions}>
                  <Pressable
                    testID={`sa-reject-${u.id}`}
                    onPress={() =>
                      setReject({
                        user: u,
                        reason: (u as any).rejectionReason || "",
                        busy: false,
                      })
                    }
                    style={({ pressed }) => [
                      s.actionBtn,
                      s.actionBtnReject,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={16}
                      color={colors.error}
                    />
                    <Text style={s.actionBtnRejectText}>Reject</Text>
                  </Pressable>
                  <Pressable
                    testID={`sa-activate-${u.id}`}
                    onPress={() => setActivateUser(u)}
                    style={({ pressed }) => [
                      s.actionBtn,
                      s.actionBtnActivate,
                      pressed && { opacity: 0.9 },
                    ]}
                  >
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color={colors.onBrand}
                    />
                    <Text style={s.actionBtnActivateText}>Activate</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
          {pendingAdmins.length > 2 ? (
            <Pressable
              testID="sa-pending-viewall"
              onPress={() => router.push("/users")}
              style={({ pressed }) => [
                s.viewAllRow,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={s.linkText}>
                View all {pendingAdmins.length} requests
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={colors.brandPrimary}
              />
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={[s.card, s.caughtUpCard]} testID="sa-caughtup-card">
          <Ionicons
            name="checkmark-circle"
            size={18}
            color={colors.success}
          />
          <View style={{ flex: 1 }}>
            <Text style={s.caughtUpTitle}>All caught up</Text>
            <Text style={s.rowMeta}>No pending admin approvals</Text>
          </View>
        </View>
      )}

      {/* Insights dashboard — stats, charts, recents & quick sections.
          Sits right after the action items (approvals/expiry) so daily
          work stays first, analytics second. */}
      <SuperAdminInsights
        trips={trips}
        payments={payments}
        users={users}
        activeTenant={activeTenant}
        outstanding={outstanding}
      />

      {/* 3 ─ Tenants overview */}
      <View style={s.card} testID="sa-tenants-card">
        <View style={s.cardHeadRow}>
          <View style={s.cardHeadLeft}>
            <Ionicons
              name="business-outline"
              size={15}
              color={colors.brandPrimary}
            />
            <Text style={s.cardTitle}>Tenants</Text>
          </View>
        </View>
        {admins.length === 0 ? (
          <Text style={s.cardHint}>
            No Admin users yet. Create one from Manage → Users.
          </Text>
        ) : (
          admins.slice(0, 4).map((a) => {
            const sub = summarizeSubscription(a);
            const active = activeTenant === a.id;
            const tCount = tripsThisMonth[a.id] || 0;
            return (
              <Pressable
                key={a.id}
                testID={`sa-tenant-${a.id}`}
                onPress={() => onSwitchTenant(active ? null : a.id)}
                style={({ pressed }) => [
                  s.row,
                  active && s.rowActive,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    {a.name}
                    {a.businessName ? (
                      <Text style={s.rowMeta}>{`  ${a.businessName}`}</Text>
                    ) : null}
                  </Text>
                  <Text style={s.rowMeta} numberOfLines={1}>
                    {sub.planLabel}
                    {sub.remainingDays !== null
                      ? `  ${sub.remainingDays}d left`
                      : ""}
                    {`  ${tCount} trip${tCount === 1 ? "" : "s"} this month`}
                  </Text>
                </View>
                {active ? (
                  <View style={[s.statusPill, s.pillSuccess]}>
                    <Text style={[s.statusPillText, s.pillSuccessText]}>
                      Viewing
                    </Text>
                  </View>
                ) : (
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.muted}
                  />
                )}
              </Pressable>
            );
          })
        )}
        {/* Reset to the aggregate view */}
        <Pressable
          testID="sa-tenant-all"
          onPress={() => onSwitchTenant(null)}
          style={({ pressed }) => [
            s.row,
            !activeTenant && !dashboardMode && s.rowActive,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons
            name="apps-outline"
            size={16}
            color={colors.brandPrimary}
            style={{ marginRight: spacing.sm }}
          />
          <Text style={[s.rowTitle, { flex: 1 }]} numberOfLines={1}>
            All Tenants (Super Admin view)
          </Text>
          {!activeTenant && !dashboardMode ? (
            <View style={[s.statusPill, s.pillSuccess]}>
              <Text style={[s.statusPillText, s.pillSuccessText]}>
                Viewing
              </Text>
            </View>
          ) : null}
        </Pressable>
        {/* Full tenant directory (searchable sheet). */}
        <View style={{ marginTop: spacing.sm }}>
          <Button
            testID="sa-tenants-viewall"
            label="View All Tenants"
            variant="secondary"
            fullWidth
            onPress={onViewAllTenants}
          />
        </View>
      </View>

      {/* Activate = pick a plan in the shared SubscriptionManager (the
          same modal Manage → Users uses; saving a plan flips the admin
          to active). */}
      <SubscriptionManager
        visible={activateUser !== null}
        user={activateUser}
        onClose={() => setActivateUser(null)}
        onChanged={async (u) => {
          // Keep the sheet open with the updated user so "Activate Now"
          // stays reachable after a plan is assigned.
          setActivateUser((u.status || "active") === "pending" ? u : null);
          await onChanged();
        }}
      />

      {/* Reject with reason — mirrors Manage → Users exactly. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={reject !== null}
        animationType="fade"
        onRequestClose={() => setReject(null)}
      >
        <Pressable style={s.backdrop} onPress={() => setReject(null)}>
          <Pressable style={s.dialog} onPress={() => {}}>
            <Text style={s.dialogTitle}>Reject {reject?.user.name}?</Text>
            <Text style={s.cardHint}>
              They&apos;ll see this reason on their next sign-in attempt.
            </Text>
            <Field
              testID="sa-reject-reason"
              label="Reason"
              placeholder="e.g. Duplicate registration"
              value={reject?.reason || ""}
              onChangeText={(t) =>
                setReject((r) => (r ? { ...r, reason: t } : r))
              }
              autoCapitalize="sentences"
            />
            <View style={s.dialogBtnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  testID="sa-reject-cancel"
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setReject(null)}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  testID="sa-reject-confirm"
                  label={"Reject"}
                  variant="danger"
                  disabled={reject?.busy}
                  onPress={confirmReject}
                  fullWidth
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  plansEntry: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    marginBottom: spacing.md,
  },
  plansEntryTitle: { fontSize: 14, fontWeight: "800", color: colors.brandPrimary },
  plansEntryHint: { fontSize: 12, color: colors.onSurfaceSecondary, marginTop: 1 },
  wrap: {
    paddingHorizontal: spacing.lg,
    marginTop: spacing.lg,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    marginBottom: spacing.sm,
  },
  headTitle: {
    ...type.sectionHead,
    color: colors.onSurfaceSecondary,
    flex: 1,
  },
  statsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    alignItems: "center",
    gap: 2,
  },
  statCardAlert: {
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
  },
  statValue: {
    ...type.statAmount,
    color: colors.onSurface,
  },
  statLabel: {
    ...type.meta,
    color: colors.muted,
  },
  cardHeadLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  cardAmber: {
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
  },
  cardHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xs,
  },
  cardTitle: {
    ...type.cardTitle,
    color: colors.onSurface,
  },
  cardHint: {
    ...type.meta,
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  countPill: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.error,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  countPillText: {
    ...type.meta,
    fontWeight: "700",
    color: colors.onError,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
  },
  rowActive: {
    backgroundColor: colors.brandTertiary,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    ...type.body,
    fontWeight: "700",
  },
  rowTitle: {
    ...type.body,
    fontWeight: "600",
    color: colors.onSurface,
  },
  rowMeta: {
    ...type.meta,
    color: colors.muted,
    marginTop: 1,
  },
  // Approval sub-card: info on top, 50/50 thumb-friendly action buttons
  // at the bottom (min 44px tall — blueprint thumb-zone rule).
  approvalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  approvalInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  approvalActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + 2,
  },
  actionBtnReject: {
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  actionBtnRejectText: {
    ...type.meta,
    fontWeight: "700",
    color: colors.error,
  },
  actionBtnActivate: {
    backgroundColor: colors.brand,
  },
  actionBtnActivateText: {
    ...type.meta,
    fontWeight: "700",
    color: colors.onBrand,
  },
  caughtUpCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderColor: colors.successBg,
  },
  caughtUpTitle: {
    ...type.body,
    fontWeight: "600",
    color: colors.success,
  },
  viewAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    marginTop: spacing.xs,
  },
  // Plan-expiry reminder banner (amber = expiring soon, red = expired).
  reminder: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  reminderAmber: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  reminderRed: {
    backgroundColor: colors.errorBg,
    borderColor: colors.error,
  },
  reminderTitle: {
    ...type.body,
    fontWeight: "700",
  },
  reminderText: {
    ...type.meta,
    color: colors.onSurfaceSecondary,
    marginTop: 1,
  },
  reminderAction: {
    ...type.meta,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
  statusPill: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  statusPillText: {
    ...type.meta,
    fontWeight: "700",
  },
  pillAmber: { backgroundColor: "#FEF3C7" },
  pillAmberText: { color: "#B45309" },
  pillRed: { backgroundColor: colors.errorBg },
  pillRedText: { color: colors.error },
  pillSuccess: { backgroundColor: colors.successBg },
  pillSuccessText: { color: colors.success },
  linkText: {
    ...type.meta,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
  manageChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  manageChipText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  dialogTitle: {
    ...type.cardTitle,
    color: colors.onSurface,
    marginBottom: spacing.xs,
  },
  dialogBtnRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
});
