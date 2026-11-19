import { useEffect, useState } from "react";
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
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};
export const BIZ_LABEL: Record<string, string> = {
  vehicle_owner: "Vehicle Owner",
  material_supplier: "Material Supplier",
  both: "Vehicle Owner + Material Supplier",
};

/** Profile → Subscription Details: plan, days left, start & expiry, a
 *  warning when the plan ends within 7 days (or has ended) and a Renew
 *  button. Uses a fresh copy of the user from the server when online. */
export function SubscriptionDetailsCard({ user }: { user: User }) {
  const router = useRouter();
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
      <View style={styles.head}>
        <Ionicons name="ribbon-outline" size={18} color={colors.brandPrimary} />
        <Text style={styles.cardTitle}>Subscription Details</Text>
      </View>

      <View style={styles.planRow}>
        <Text style={styles.planName} testID="profile-sub-plan">{s.planLabel}</Text>
        <View style={[styles.pill, { borderColor: tone }]}>
          <Text style={[styles.pillText, { color: tone }]} testID="profile-sub-days">
            {expired ? "Expired" : `${days} ${days === 1 ? "Day" : "Days"} Left`}
          </Text>
        </View>
      </View>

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
          <Text style={styles.dateValue} testID="profile-sub-expiry">{fmtDate(s.expiresAt)}</Text>
        </View>
      </View>

      {expired || soon ? (
        <View style={[styles.warn, expired ? styles.red : styles.amber]} testID="profile-sub-warning">
          <Ionicons name="alarm" size={16} color={tone} />
          <Text style={[styles.warnText, { color: tone }]}>
            {expired
              ? "Your plan has ended. Renew to continue using LoadMaster."
              : days <= 0
                ? "Your plan ends today. Renew to avoid interruption."
                : `Your plan ends in ${days} ${days === 1 ? "day" : "days"}. Renew to avoid interruption.`}
          </Text>
        </View>
      ) : null}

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
  head: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: spacing.sm },
  cardTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  planRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  planName: { fontSize: 16, fontWeight: "800", color: colors.onSurface, flex: 1 },
  typeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: spacing.md, marginBottom: spacing.sm },
  typeValue: { fontSize: 13.5, fontWeight: "700", color: colors.onSurface, flexShrink: 1, textAlign: "right" },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  pillText: { fontSize: 11, fontWeight: "700" },
  datesRow: { flexDirection: "row", gap: spacing.sm },
  dateBox: {
    flex: 1,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  dateLabel: { fontSize: 10.5, fontWeight: "700", color: colors.muted, letterSpacing: 0.4 },
  dateValue: { fontSize: 13.5, fontWeight: "700", color: colors.onSurface, marginTop: 3 },
  warn: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  amber: { backgroundColor: "#FFFBEB", borderColor: "#FCD34D" },
  red: { backgroundColor: colors.errorBg, borderColor: "#FCA5A5" },
  warnText: { flex: 1, fontSize: 12, fontWeight: "700", lineHeight: 17 },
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
