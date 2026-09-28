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
import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { SUBSCRIPTION_PLANS, type SubscriptionPlan, type User } from "./types";
import { setUserDisabled, updateUserSubscription } from "./store";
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
  return {
    plan,
    planLabel: meta?.label || "No Plan",
    planShort: meta?.short || "—",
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
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Props = {
  visible: boolean;
  user: User | null;
  onClose: () => void;
  onChanged: (u: User) => void;
};

export function SubscriptionManager({ visible, user, onClose, onChanged }: Props) {
  const toast = useToast();
  const summary = useMemo(() => summarizeSubscription(user), [user]);
  const [planPickerFor, setPlanPickerFor] = useState<
    "change" | "extend" | "renew" | null
  >(null);
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const applyAction = async (
    action: "assign" | "change" | "extend" | "renew" | "toggle_auto",
    body: { plan?: string; autoDisable?: boolean } = {},
  ) => {
    setBusy(true);
    try {
      const next = await updateUserSubscription(user.id, {
        action,
        ...body,
      } as any);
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

  const isExpired = summary.status === "expired";
  const statusMeta = STATUS_META[summary.status];

  return (
    <Modal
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
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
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
              {isExpired || !summary.plan ? (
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
                  When on, the user can&apos;t sign in after the expiry date
                  until you assign a new plan.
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
          </ScrollView>

          {/* Plan picker overlay */}
          {planPickerFor ? (
            <View style={styles.pickerOverlay}>
              <View style={styles.pickerCard}>
                <Text style={styles.pickerTitle}>
                  {planPickerFor === "change"
                    ? "Change to which plan?"
                    : planPickerFor === "extend"
                      ? "Extend by which plan?"
                      : "Renew with which plan?"}
                </Text>
                {SUBSCRIPTION_PLANS.map((p) => (
                  <Pressable
                    key={p.key}
                    testID={`sub-plan-${p.key}`}
                    onPress={() =>
                      applyAction(
                        planPickerFor === "extend"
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
                      pressed && { opacity: 0.9 },
                      busy && { opacity: 0.5 },
                    ]}
                  >
                    <View>
                      <Text style={styles.planOptionLabel}>{p.label}</Text>
                      <Text style={styles.planOptionHint}>{p.short}</Text>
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
    fontWeight: "900",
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
