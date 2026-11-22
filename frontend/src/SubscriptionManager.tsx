import { useLoadingPopup } from "./globalLoading";
/**
 * Subscription manager modal — Super-Admin-only surface for viewing and
 * changing a user's plan (Monthly / 6 Months / Yearly). Exposes:
 *   • current plan / start / expiry / remaining days / status
 *   • Change Plan (plan selector, sets start = now)
 *   • Extend Plan (adds another plan-worth of days to current expiry)
 *   • Renew Plan (expired users, resets start = now)
 *   • Disable / Enable (uses existing setUserDisabled)
 *   • Auto Disable toggle (backend-persisted)
 *
 * Route-less: any screen imports it and mounts it with `visible`.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing, input } from "./theme";
import {
  ADMIN_PERMISSION_MODULES,
  DEFAULT_ADMIN_PERMISSIONS,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlan,
  type User,
  type UserPermissions,
} from "./types";
import { setUserDisabled, updateUser, updateUserSubscription } from "./store";
import { PermissionModal } from "./PermissionModal";
import { apiGetSubscriptionPlans, apiSubscriptionHistory, plansForBiz, type SubPlanInfo } from "./api";
import { newPayInput, PaymentFields, payToApi, type PayInput } from "./PaymentFields";
import { useToast } from "./Toast";

type SubStatus = "none" | "active" | "expired" | "disabled";

export type SubscriptionSummary = {
  plan: SubscriptionPlan | null;
  planLabel: string;
  planShort: string;
  startAt: string | null;
  expiresAt: string | null;
  remainingDays: number | null;
  status: SubStatus;
  autoDisable: boolean;
};

/** Pure helper — derive everything the UI needs from a User record. */
/** Plan ended, or ends within 7 days — shared by the Home bell badge and
 *  the Notifications "Plans Ending" card so they always match. */
export function isPlanEndingSoon(u: User | null | undefined): boolean {
  const s = summarizeSubscription(u);
  return s.status === "expired" || (s.status === "active" && (s.remainingDays ?? 99) <= 7);
}

export function summarizeSubscription(u: User | null | undefined): SubscriptionSummary {
  const plan = (u?.subscriptionPlan as SubscriptionPlan | null | undefined) || null;
  const start = u?.subscriptionStartAt || null;
  const exp = u?.subscriptionExpiresAt || null;
  const autoDisable = u?.subscriptionAutoDisable !== false;
  const disabled = Boolean(u?.disabled);
  let remainingDays: number | null = null;
  let status: SubStatus = "none";
  if (exp) {
    const t = new Date(exp).getTime();
    if (!isNaN(t)) {
      const diffMs = t - Date.now();
      remainingDays = Math.max(0, Math.ceil(diffMs / 86_400_000));
      status = diffMs <= 0 ? "expired" : "active";
    }
  }
  if (disabled) status = "disabled";
  else if (!plan) status = "none";
  const meta = SUBSCRIPTION_PLANS.find((p) => p.key === plan);
  const snapName = u?.subscriptionPlanName || null;
  return {
    plan,
    planLabel: snapName || meta?.label || (plan ? plan : "No Plan"),
    planShort: snapName || meta?.short || (plan ? plan : "—"),
    startAt: start,
    expiresAt: exp,
    remainingDays,
    status,
    autoDisable,
  };
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

type Props = {
  visible: boolean;
  user: User | null;
  onClose: () => void;
  onChanged: (u: User) => void;
};

export function SubscriptionManager({ visible, user, onClose, onChanged }: Props) {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const summary = useMemo(() => summarizeSubscription(user), [user]);
  const [planPickerFor, setPlanPickerFor] = useState<
    "assign" | "change" | "extend" | "renew" | null
  >(null);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Updating plan...");
  const [permEditorOpen, setPermEditorOpen] = useState(false);
  const [permsReviewed, setPermsReviewed] = useState(false);
  // Live plan catalogue (Super Admin's own names/prices) for the picker.
  const [catalog, setCatalog] = useState<SubPlanInfo[]>([]);
  const [reason, setReason] = useState("");
  const [payIn, setPayIn] = useState<PayInput>(newPayInput());
  const [history, setHistory] = useState<any[]>([]);
  const uid = user?.id;
  const loadHistory = useCallback(() => {
    if (!uid) return;
    apiSubscriptionHistory(uid)
      .then((r) => setHistory(r.items || []))
      .catch(() => {});
  }, [uid]);
  useEffect(() => {
    if (visible) loadHistory();
  }, [visible, loadHistory]);
  useEffect(() => {
    if (!visible) return;
    apiGetSubscriptionPlans(true)
      .then((r) => setCatalog(r.plans || []))
      .catch(() => {});
  }, [visible]);

  // Activation mode = the opened user is a PENDING admin. The sheet then
  // becomes a 3-step checklist: 1) assign a plan, 2) review the admin's
  // permissions, 3) "Activate Now" (enabled only after both checks pass).
  const isActivation = (user?.status || "active") === "pending";

  // The permissions review must be redone each time the sheet is opened.
  useEffect(() => {
    if (visible) setPermsReviewed(false);
  }, [visible, user?.id]);

  // Effective permission set = defaults merged with anything saved.
  const effPerms = useMemo<UserPermissions>(
    () => ({
      ...DEFAULT_ADMIN_PERMISSIONS,
      ...((user?.permissions as UserPermissions) || {}),
    }),
    [user],
  );
  const grantedCount = useMemo(
    () =>
      ADMIN_PERMISSION_MODULES.reduce((n, m) => {
        const v = effPerms[m.key];
        // Defaults-are-on model — matches users.tsx countGranted().
        return n + ((v === undefined || v === null ? true : Boolean(v)) ? 1 : 0);
      }, 0),
    [effPerms],
  );

  if (!user) return null;

  const applyAction = async (
    action: "assign" | "change" | "extend" | "renew" | "toggle_auto",
    body: { plan?: string; autoDisable?: boolean } = {},
  ) => {
    if ((action === "extend" || action === "renew") && !reason.trim()) {
      toast.show("Enter a reason for this manual extension", "error");
      return;
    }
    let payBody = {};
    if (action === "assign" || action === "extend" || action === "renew") {
      const price = catalog.find((c) => c.key === body.plan)?.price;
      const pr = payToApi(payIn, price);
      if (pr.error) {
        toast.show(pr.error, "error");
        return;
      }
      payBody = pr.body || {};
    }
    setBusy(true);
    try {
      const next = await updateUserSubscription(user.id, {
        action,
        ...body,
        ...payBody,
        ...(action === "toggle_auto" ? {} : { reason: reason.trim() || undefined }),
      } as any);
      setReason("");
      setPayIn(newPayInput());
      loadHistory();
      onChanged(next);
      if (action === "toggle_auto") {
        toast.success(
          next.subscriptionAutoDisable
            ? "Auto Disable turned on"
            : "Auto Disable turned off",
        );
      } else {
        toast.success("Subscription updated");
      }
    } catch (e: any) {
      toast.show(e?.message || "Failed to update subscription", "error");
    } finally {
      setBusy(false);
      setPlanPickerFor(null);
    }
  };

  const toggleDisabled = async () => {
    setBusy(true);
    try {
      await setUserDisabled(user.id, !user.disabled);
      onChanged({ ...user, disabled: !user.disabled });
      toast.success(user.disabled ? "User enabled" : "User disabled");
    } catch (e: any) {
      toast.show(e?.message || "Failed to update user", "error");
    } finally {
      setBusy(false);
    }
  };

  // ---- Activation checklist (pending admins only) ----
  const planOk = summary.status === "active";
  // Permissions review is RECOMMENDED but no longer blocks activation —
  // defaults are already all-on (13/13), so requiring an explicit
  // open-and-close of the editor left "Activate Now" stuck disabled and
  // read like an error (client report, Oct 2026). Assigning a plan is
  // the only gate now.
  const canActivate = planOk && !busy;

  const savePermissions = async (next: UserPermissions) => {
    setPermEditorOpen(false);
    setBusy(true);
    try {
      await updateUser(user.id, { permissions: next } as any);
      onChanged({ ...user, permissions: next });
      setPermsReviewed(true);
      toast.success("Permissions saved");
    } catch (e: any) {
      toast.show(e?.message || "Failed to save permissions", "error");
    } finally {
      setBusy(false);
    }
  };

  const activateNow = async () => {
    setBusy(true);
    try {
      await updateUser(user.id, { status: "active" } as any);
      onChanged({ ...user, status: "active" });
      toast.success(`${user.name} activated`);
      onClose();
    } catch (e: any) {
      toast.show(e?.message || "Could not activate", "error");
    } finally {
      setBusy(false);
    }
  };

  const isExpired = summary.status === "expired";
  const statusMeta = STATUS_META[summary.status];

  return (
    <Modal
      avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Subscription</Text>
              <Text style={styles.subtitle}>{user.name}</Text>
            </View>
            <Pressable
              testID="sub-close"
              onPress={onClose}
              hitSlop={8}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView
            style={{ flexShrink: 1, flexGrow: 0 }}
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
            {/* Pending-admin activation hint */}
            {(user.status || "active") === "pending" ? (
              <View style={styles.activationBanner}>
                <Ionicons
                  name="information-circle"
                  size={16}
                  color={colors.brandPrimary}
                />
                <Text style={styles.activationBannerText}>
                  {user.requestedPlan
                    ? `Requested plan: ${user.requestedPlanName || SUBSCRIPTION_PLANS.find((p) => p.key === user.requestedPlan)?.label || user.requestedPlan}${user.requestedPlanPrice != null ? ` (₹${Math.round(user.requestedPlanPrice).toLocaleString("en-IN")})` : ""}. `
                    : ""}
                  {planOk
                    ? "Plan assigned — tap Activate Now at the bottom. Reviewing permissions is optional."
                    : "Pending activation — assign a plan above, then tap Activate Now at the bottom. Reviewing permissions is optional."}
                </Text>
              </View>
            ) : null}

            {/* Subscription history (trial, payments, manual changes). */}
            {history.length ? (
              <View style={styles.card} testID="sub-history">
                <Text style={styles.historyTitle}>Subscription History</Text>
                {history.slice(0, 8).map((h) => (
                  <View key={h.id} style={styles.historyRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.historyMain}>
                        {h.planName || h.plan} · ₹{Math.round(h.price || 0).toLocaleString("en-IN")} · {h.days} days
                      </Text>
                      <Text style={styles.historySub}>
                        {String(h.startAt || "").slice(0, 10)} → {String(h.expiresAt || "").slice(0, 10)} ·{" "}
                        {h.source === "razorpay" ? `Paid online${h.paymentId ? ` (${h.paymentId})` : ""}` : `Manual ${h.action}`}
                        {h.reason ? ` · ${h.reason}` : ""}
                        {h.paymentStatus && h.paymentStatus !== "none"
                          ? ` · ${h.paymentStatus === "paid" ? `Paid ₹${Math.round(h.amountPaid || 0).toLocaleString("en-IN")}${h.paymentMode ? ` (${h.paymentMode})` : ""}` : h.paymentStatus === "pending" ? "Payment Pending" : h.paymentStatus === "refunded" ? "Refunded" : "Free"}`
                          : ""}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Summary card */}
            <View style={styles.card}>
              <View style={styles.summaryRow}>
                <View style={[styles.planBadge, planBadgeTone(summary.plan)]}>
                  <Text style={styles.planBadgeText}>
                    {summary.planShort.toUpperCase()}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: statusMeta.bg },
                  ]}
                >
                  <Ionicons
                    name={statusMeta.icon as any}
                    size={11}
                    color={statusMeta.fg}
                  />
                  <Text style={[styles.statusPillText, { color: statusMeta.fg }]}>
                    {statusMeta.label}
                  </Text>
                </View>
              </View>

              <View style={styles.remainingWrap}>
                <Text style={styles.remainingLabel}>Remaining</Text>
                <Text
                  style={[
                    styles.remainingValue,
                    isExpired && { color: colors.error },
                  ]}
                >
                  {summary.remainingDays == null
                    ? "—"
                    : `${summary.remainingDays} ${
                        summary.remainingDays === 1 ? "day" : "days"
                      }`}
                </Text>
              </View>

              <View style={styles.dateRow}>
                <View style={styles.dateCol}>
                  <Text style={styles.dateLabel}>Started</Text>
                  <Text style={styles.dateValue}>
                    {fmtDate(summary.startAt)}
                  </Text>
                </View>
                <View style={styles.dateCol}>
                  <Text style={styles.dateLabel}>Expires</Text>
                  <Text style={styles.dateValue}>
                    {fmtDate(summary.expiresAt)}
                  </Text>
                </View>
              </View>
            </View>

            {/* Action buttons */}
            <View style={styles.actionsRow}>
              <ActionBtn
                testID="sub-change-plan"
                icon="swap-horizontal"
                label="Change Plan"
                onPress={() => setPlanPickerFor("change")}
                disabled={busy}
              />
              {!summary.plan ? (
                <ActionBtn
                  testID="sub-assign"
                  icon="add-circle-outline"
                  label="Assign Plan"
                  onPress={() => setPlanPickerFor("assign")}
                  disabled={busy}
                  tone="success"
                />
              ) : isExpired ? (
                <ActionBtn
                  testID="sub-renew"
                  icon="refresh"
                  label="Renew Plan"
                  onPress={() => setPlanPickerFor("renew")}
                  disabled={busy}
                  tone="success"
                />
              ) : (
                <ActionBtn
                  testID="sub-extend"
                  icon="add-circle-outline"
                  label="Extend Plan"
                  onPress={() => setPlanPickerFor("extend")}
                  disabled={busy}
                  tone="success"
                />
              )}
              {user.disabled ? (
                <ActionBtn
                  testID="sub-enable"
                  icon="checkmark-circle"
                  label="Enable"
                  onPress={toggleDisabled}
                  disabled={busy}
                  tone="success"
                />
              ) : (
                <ActionBtn
                  testID="sub-disable"
                  icon="pause"
                  label="Disable"
                  onPress={toggleDisabled}
                  disabled={busy}
                  tone="danger"
                />
              )}
            </View>

            {/* Auto Disable toggle */}
            <Pressable
              testID="sub-auto-toggle"
              onPress={() =>
                applyAction("toggle_auto", { autoDisable: !summary.autoDisable })
              }
              disabled={busy}
              style={({ pressed }) => [
                styles.autoRow,
                pressed && { opacity: 0.85 },
              ]}
            >
              <View style={styles.autoTextWrap}>
                <Text style={styles.autoTitle}>Auto Disable on Expiry</Text>
                <Text style={styles.autoHint}>
                  When on, the user is sent to the Subscribe page after the
                  expiry date and can&apos;t use the business until a plan is active.
                </Text>
              </View>
              <View
                style={[
                  styles.switchTrack,
                  summary.autoDisable
                    ? styles.switchOn
                    : styles.switchOff,
                ]}
              >
                <View
                  style={[
                    styles.switchThumb,
                    summary.autoDisable ? styles.thumbOn : styles.thumbOff,
                  ]}
                />
              </View>
            </Pressable>

            {/* Step 2 — Admin permissions review (activation only) */}
            {isActivation ? (
              <View style={styles.permCard}>
                <View style={styles.permHeaderRow}>
                  <Text style={styles.permTitle}>Admin Permissions</Text>
                  <Text style={styles.permCountPill}>
                    {grantedCount} / {ADMIN_PERMISSION_MODULES.length} on
                  </Text>
                </View>
                <Text style={styles.permHint}>
                  Review the features assigned to this Admin. Enable only
                  what they specifically need.
                </Text>
                <View style={styles.permChipsRow}>
                  {ADMIN_PERMISSION_MODULES.filter((m) => {
                    const v = effPerms[m.key];
                    return v === undefined || v === null ? true : Boolean(v);
                  })
                    .slice(0, 6)
                    .map((m) => (
                      <View key={m.key} style={styles.permChip}>
                        <Text style={styles.permChipText}>{m.label}</Text>
                      </View>
                    ))}
                  {grantedCount > 6 ? (
                    <View style={styles.permChip}>
                      <Text style={styles.permChipText}>
                        +{grantedCount - 6}
                      </Text>
                    </View>
                  ) : null}
                  {grantedCount === 0 ? (
                    <Text style={styles.permChipEmpty}>
                      No modules enabled yet
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  testID="activation-add-permission"
                  onPress={() => setPermEditorOpen(true)}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.addPermBtn,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <Ionicons
                    name="shield-checkmark"
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.addPermBtnText}>
                    {permsReviewed ? "Edit Permissions" : "Review Permissions"}
                  </Text>
                </Pressable>
                {permsReviewed ? (
                  <View style={styles.reviewedRow}>
                    <Ionicons
                      name="checkmark-circle"
                      size={14}
                      color={colors.success}
                    />
                    <Text style={styles.reviewedText}>
                      Permissions reviewed
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          {/* Step 3 — Activate Now footer (activation only) */}
          {isActivation ? (
            <View
              style={[
                styles.activateFooter,
                { paddingBottom: insets.bottom + spacing.md },
              ]}
            >
              <View style={styles.checklist}>
                <View style={styles.checkItem}>
                  <Ionicons
                    name={planOk ? "checkmark-circle" : "ellipse-outline"}
                    size={15}
                    color={planOk ? colors.success : colors.muted}
                  />
                  <Text
                    style={[styles.checkText, planOk && styles.checkTextDone]}
                  >
                    {planOk
                      ? "Subscription plan assigned"
                      : "Assign a subscription plan"}
                  </Text>
                </View>
                <Pressable
                  testID="activation-review-item"
                  onPress={() => setPermEditorOpen(true)}
                  style={styles.checkItem}
                >
                  <Ionicons
                    name={
                      permsReviewed ? "checkmark-circle" : "ellipse-outline"
                    }
                    size={15}
                    color={permsReviewed ? colors.success : colors.brandPrimary}
                  />
                  <Text
                    style={[
                      styles.checkText,
                      permsReviewed && styles.checkTextDone,
                      !permsReviewed && { color: colors.brandPrimary },
                    ]}
                  >
                    {permsReviewed
                      ? "Permissions reviewed"
                      : "Review admin permissions (optional)"}
                  </Text>
                  {!permsReviewed ? (
                    <Ionicons
                      name="chevron-forward"
                      size={13}
                      color={colors.brandPrimary}
                    />
                  ) : null}
                </Pressable>
              </View>
              <Pressable
                testID="activation-activate-now"
                onPress={activateNow}
                disabled={!canActivate}
                style={({ pressed }) => [
                  styles.activateBtn,
                  !canActivate && styles.activateBtnDisabled,
                  pressed && canActivate && { opacity: 0.9 },
                ]}
              >
                <Ionicons name="checkmark-done" size={18} color="#FFFFFF" />
                <Text style={styles.activateBtnText}>
                  {"Activate Now"}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Permission editor for the activation checklist. Closing it
              WITHOUT saving still marks the review done — the Super
              Admin saw the granted modules, which is all step 2 asks.
              (Before, only a Save counted, so "Activate Now" stayed
              greyed out forever = the reported button error.) */}
          <PermissionModal
            visible={permEditorOpen}
            initial={effPerms}
            subject="admin"
            onCancel={() => {
              setPermEditorOpen(false);
              setPermsReviewed(true);
            }}
            onSave={savePermissions}
          />

          {/* Plan picker overlay */}
          {planPickerFor ? (
            <View style={styles.pickerOverlay}>
              <View style={styles.pickerCard}>
                <Text style={styles.pickerTitle}>
                  {planPickerFor === "assign"
                    ? "Assign which plan?"
                    : planPickerFor === "change"
                      ? "Change to which plan?"
                      : planPickerFor === "extend"
                        ? "Extend by which plan?"
                        : "Renew with which plan?"}
                </Text>
                <TextInput
                  testID="sub-reason"
                  value={reason}
                  onChangeText={setReason}
                  placeholder={
                    planPickerFor === "extend" || planPickerFor === "renew"
                      ? "Reason (required, saved in audit log)"
                      : "Reason / note (optional)"
                  }
                  placeholderTextColor={colors.muted}
                  style={styles.reasonInput}
                />
                {planPickerFor !== "change" ? (
                  <PaymentFields testIDPrefix="sub-pay" value={payIn} onChange={setPayIn} price={undefined} />
                ) : (
                  <Text style={styles.historySub}>Plan change only — no new income is recorded.</Text>
                )}
                {(catalog.length
                  ? plansForBiz(catalog, user?.businessType).map((c) => ({
                      key: c.key,
                      label: c.displayName,
                      short: `₹${Math.round(c.price).toLocaleString("en-IN")} · ${c.days} days${c.enabled ? "" : " · Hidden"}`,
                    }))
                  : SUBSCRIPTION_PLANS
                ).map((p) => (
                  <Pressable
                    key={p.key}
                    testID={`sub-plan-${p.key}`}
                    onPress={() =>
                      applyAction(
                        planPickerFor === "assign"
                          ? "assign"
                          : planPickerFor === "extend"
                            ? "extend"
                            : planPickerFor === "renew"
                              ? "renew"
                              : "change",
                        { plan: p.key },
                      )
                    }
                    disabled={busy}
                    style={({ pressed }) => [
                      styles.planOption,
                      user.requestedPlan === p.key && styles.planOptionRequested,
                      pressed && { opacity: 0.9 },
                    ]}
                  >
                    <View>
                      <Text style={styles.planOptionLabel}>{p.label}</Text>
                      <Text style={styles.planOptionHint}>
                        {p.short}
                        {user.requestedPlan === p.key ? "  · Requested" : ""}
                      </Text>
                    </View>
                    <Ionicons
                      name="chevron-forward"
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>
                ))}
                <Pressable
                  testID="sub-plan-cancel"
                  onPress={() => setPlanPickerFor(null)}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.pickerCancel,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text style={styles.pickerCancelText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function ActionBtn({
  testID,
  icon,
  label,
  onPress,
  disabled,
  tone = "brand",
}: {
  testID?: string;
  icon: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "brand" | "success" | "danger";
}) {
  const toneStyle =
    tone === "danger"
      ? styles.actionDanger
      : tone === "success"
        ? styles.actionSuccess
        : styles.actionBrand;
  const toneText =
    tone === "danger"
      ? styles.actionDangerText
      : tone === "success"
        ? styles.actionSuccessText
        : styles.actionBrandText;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionBtn,
        toneStyle,
        pressed && { opacity: 0.85 },
        disabled && { opacity: 0.5 },
      ]}
    >
      <Ionicons name={icon as any} size={14} color={toneText.color} />
      <Text style={[styles.actionText, toneText]}>{label}</Text>
    </Pressable>
  );
}

const STATUS_META: Record<
  SubStatus,
  { label: string; icon: string; bg: string; fg: string }
> = {
  active: {
    label: "ACTIVE",
    icon: "checkmark-circle",
    bg: colors.successBg,
    fg: colors.success,
  },
  expired: {
    label: "EXPIRED",
    icon: "alert-circle",
    bg: colors.errorBg,
    fg: colors.error,
  },
  disabled: {
    label: "DISABLED",
    icon: "pause-circle",
    bg: "#F1F5F9",
    fg: colors.muted,
  },
  none: {
    label: "NO PLAN",
    icon: "help-circle",
    bg: "#FEF3C7",
    fg: "#92400E",
  },
};

function planBadgeTone(plan: SubscriptionPlan | null) {
  switch (plan) {
    case "trial":
      return { backgroundColor: colors.successBg };
    case "monthly":
      return { backgroundColor: colors.brandSecondary };
    case "six_months":
      return { backgroundColor: "#EDE9FE" };
    case "yearly":
      return { backgroundColor: "#DCFCE7" };
    default:
      return { backgroundColor: "#F1F5F9" };
  }
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surfaceSecondary,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: "90%",
    minHeight: "50%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.onSurface,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  planBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  planBadgeText: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.6,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  remainingWrap: {
    alignItems: "center",
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  remainingLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  remainingValue: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: "900",
    color: colors.brand,
    letterSpacing: 0.4,
  },
  dateRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.md,
    gap: spacing.md,
  },
  dateCol: {
    flex: 1,
  },
  dateLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: 3,
  },
  dateValue: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  actionBrand: {
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
  },
  actionBrandText: {
    color: colors.brandPrimary,
  },
  actionSuccess: {
    backgroundColor: colors.successBg,
    borderColor: "#A7F3D0",
  },
  actionSuccessText: {
    color: colors.success,
  },
  actionDanger: {
    backgroundColor: colors.errorBg,
    borderColor: "#FCA5A5",
  },
  actionDangerText: {
    color: colors.error,
  },
  actionText: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  autoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  autoTextWrap: {
    flex: 1,
  },
  autoTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  autoHint: {
    marginTop: 3,
    fontSize: 11.5,
    color: colors.muted,
    lineHeight: 15,
    fontWeight: "600",
  },
  switchTrack: {
    width: 44,
    height: 26,
    borderRadius: 13,
    padding: 2,
    justifyContent: "center",
  },
  switchOn: { backgroundColor: colors.brandPrimary },
  switchOff: { backgroundColor: "#CBD5E1" },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  thumbOn: { alignSelf: "flex-end" },
  thumbOff: { alignSelf: "flex-start" },
  // Pending-admin activation hint banner
  activationBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  activationBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
    lineHeight: 16,
  },
  // Admin permissions review card (activation mode) — mirrors the
  // "Admin Permissions" box on the Users screen.
  permCard: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  permHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  permTitle: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  permCountPill: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
  },
  permHint: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: spacing.sm,
    lineHeight: 16,
  },
  permChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: spacing.sm,
  },
  permChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSecondary,
  },
  permChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.onBrandSecondary,
  },
  permChipEmpty: {
    fontSize: 12,
    fontStyle: "italic",
    color: colors.muted,
  },
  addPermBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  addPermBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
    letterSpacing: 0.3,
  },
  reviewedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    marginTop: spacing.sm,
  },
  reviewedText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.success,
  },
  // Activate Now footer (activation mode)
  activateFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  checklist: {
    gap: 6,
    marginBottom: spacing.md,
  },
  checkItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  checkText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
  },
  checkTextDone: {
    color: colors.success,
  },
  activateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 8,
    minHeight: 40,
    borderRadius: radius.md,
  },
  activateBtnDisabled: {
    backgroundColor: "#CBD5E1",
  },
  activateBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  // Plan picker overlay
  pickerOverlay: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(15,23,42,0.35)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  pickerCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  pickerTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: spacing.md,
    textAlign: "center",
  },
  planOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  planOptionRequested: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  reasonInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: input.radius,
    paddingHorizontal: spacing.md,
    minHeight: input.height,
    marginBottom: spacing.sm,
    color: colors.onSurface,
    fontSize: 14,
  },
  historyTitle: { fontSize: 14, fontWeight: "800", color: colors.onSurface, marginBottom: 6 },
  historyRow: { paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border },
  historyMain: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  historySub: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  planOptionLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  planOptionHint: {
    marginTop: 2,
    fontSize: 11.5,
    color: colors.muted,
    fontWeight: "600",
  },
  pickerCancel: {
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    marginTop: 4,
  },
  pickerCancelText: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
  },
});
