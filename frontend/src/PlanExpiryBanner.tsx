import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { apiGetMe } from "./api";
import { summarizeSubscription } from "./SubscriptionManager";
import type { User } from "./types";

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

/** Admin Home banner: plan ends within 7 days (amber) or has ended (red).
 *  Uses a fresh copy of the user from the server when online. */
export function PlanExpiryBanner({ user }: { user: User }) {
  const [fresh, setFresh] = useState<User | null>(null);
  useEffect(() => {
    apiGetMe()
      .then((u) => setFresh(u))
      .catch(() => {});
  }, [user.id]);

  const s = summarizeSubscription(fresh || user);
  const expired = s.status === "expired";
  const soon = s.status === "active" && (s.remainingDays ?? 99) <= 7;
  if (!s.expiresAt || (!expired && !soon)) return null;

  const tone = expired ? colors.error : "#B45309";
  const days = s.remainingDays ?? 0;
  return (
    <View
      testID="plan-expiry-banner"
      style={[styles.box, expired ? styles.red : styles.amber]}
    >
      <Ionicons name="alarm" size={20} color={tone} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: tone }]}>
          {expired
            ? "Your plan has ended"
            : days <= 0
              ? "Your plan ends today"
              : `Your plan ends in ${days} ${days === 1 ? "day" : "days"}`}
        </Text>
        <Text style={styles.body}>
          {s.planLabel} · {expired ? "ended" : "valid till"} {fmtDate(s.expiresAt)}.
          Contact the Super Admin to renew and avoid interruption.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  amber: { backgroundColor: "#FFFBEB", borderColor: "#FCD34D" },
  red: { backgroundColor: colors.errorBg, borderColor: "#FCA5A5" },
  title: { fontSize: 14, fontWeight: "800" },
  body: { fontSize: 12.5, color: colors.onSurfaceSecondary, marginTop: 2, lineHeight: 17 },
});
