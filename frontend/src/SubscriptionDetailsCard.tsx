import { useEffect, useState, type ReactNode } from "react";
import { fmtDate as fmtStd } from "./dateFormat";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { apiGetMe } from "./api";
import { summarizeSubscription } from "./SubscriptionManager";
import type { User } from "./types";

const fmtDate = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return fmtStd(d);
};
export const BIZ_LABEL: Record<string, string> = {
  vehicle_owner: "Vehicle Owner",
  material_supplier: "Material Supplier",
  both: "Vehicle Owner + Material Supplier",
};

/** Profile → Subscription Details: plan, days left, start & expiry, a
 *  warning when the plan ends within 7 days (or has ended) and a Renew
 *  button. Uses a fresh copy of the user from the server when online. */
export function SubscriptionDetailsCard({ user, children }: { user: User; children?: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<User | null>(null);
  useEffect(() => {
    apiGetMe()
      .then((u) => setFresh(u))
      .catch(() => {});
  }, [user.id]);

  const s = summarizeSubscription(fresh || user);
  if (!s.expiresAt) return null;
  const expired = s.status === "expired";
  const days = s.remainingDays ?? 0;
  const soon = !expired && days <= 7;
  const tone = expired ? colors.error : soon ? "#B45309" : colors.brandPrimary;

  return (
    <View style={styles.card} testID="profile-subscription-card">
      <View style={styles.planRow}>
        <View style={styles.iconWrap}>
          <Ionicons name="ribbon-outline" size={18} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.planName} numberOfLines={1} testID="profile-sub-plan">{s.planLabel}</Text>
          <Text style={styles.validLine} testID="profile-sub-expiry">
            {expired ? "Expired on" : "Valid till"} {fmtDate(s.expiresAt)}
          </Text>
        </View>
        <View style={[styles.pill, { borderColor: tone }]}>
          <Text style={[styles.pillText, { color: tone }]} testID="profile-sub-days">
            {expired ? "Expired" : `${days} ${days === 1 ? "Day" : "Days"} Left`}
          </Text>
        </View>
      </View>

      {expired || soon ? (
        <Pressable
          testID="profile-sub-renew"
          onPress={() => router.push("/subscribe" as any)}
          style={({ pressed }) => [styles.renewBtn, pressed && { opacity: 0.85 }]}
        >
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
          <Text style={styles.renewText}>Renew Subscription</Text>
        </Pressable>
      ) : null}

      <Pressable
        testID="profile-sub-toggle"
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.8 }]}
      >
        <Text style={styles.toggleText}>{open ? "Hide Details" : "Plan Details"}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.brandPrimary} />
      </Pressable>

      {open ? (
      <View style={{ marginTop: spacing.sm }}>
      <View style={styles.typeRow} testID="profile-sub-biztype">
        <Text style={styles.dateLabel}>BUSINESS TYPE</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
          <Text style={styles.typeValue}>{BIZ_LABEL[(fresh || user).businessType || ""] || "—"}</Text>
          <Ionicons name="lock-closed" size={13} color={colors.muted} />
        </View>
      </View>

      <View style={styles.datesRow}>
        <View style={styles.dateBox}>
          <Text style={styles.dateLabel}>START DATE</Text>
          <Text style={styles.dateValue} testID="profile-sub-start">{fmtDate(s.startAt)}</Text>
        </View>
        <View style={styles.dateBox}>
          <Text style={styles.dateLabel}>{expired ? "EXPIRED ON" : "VALID TILL"}</Text>
          <Text style={styles.dateValue}>{fmtDate(s.expiresAt)}</Text>
        </View>
      </View>
      {children}
      </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  planRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  iconWrap: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  planName: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  validLine: { marginTop: 2, fontSize: 12, color: colors.muted, fontWeight: "500" },
  toggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 44, marginTop: spacing.sm, marginBottom: -spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  toggleText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  typeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: spacing.md, marginBottom: spacing.sm },
  typeValue: { fontSize: 13.5, fontWeight: "700", color: colors.onSurface, flexShrink: 1, textAlign: "right" },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontSize: 12, fontWeight: "700" },
  datesRow: { flexDirection: "row", gap: spacing.sm },
  dateBox: {
    flex: 1,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  dateLabel: { fontSize: 11.5, fontWeight: "700", color: colors.muted, letterSpacing: 0.4 },
  dateValue: { fontSize: 13.5, fontWeight: "700", color: colors.onSurface, marginTop: 3 },
  renewBtn: {
    marginTop: spacing.md,
    minHeight: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  renewText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
});
