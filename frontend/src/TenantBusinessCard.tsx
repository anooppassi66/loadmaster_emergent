import Ionicons from "@react-native-vector-icons/ionicons";
import { StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { summarizeSubscription } from "./SubscriptionManager";
import { colors, radius, spacing } from "./theme";
import type { User } from "./types";

const BIZ_LABEL: Record<string, string> = {
  vehicle_owner: "Vehicle Owner",
  material_supplier: "Material Supplier",
  both: "Vehicle Owner + Material Supplier",
};

/** Business details of the Admin the Super Admin has selected. */
export function TenantBusinessCard({ admin }: { admin: User | null }) {
  if (!admin) return null;
  const sub = summarizeSubscription(admin);
  const rows: { icon: string; text?: string | null }[] = [
    { icon: "person-outline", text: admin.name },
    { icon: "briefcase-outline", text: admin.businessType ? BIZ_LABEL[admin.businessType] || admin.businessType : null },
    { icon: "call-outline", text: admin.phone },
    { icon: "mail-outline", text: admin.gmail },
    {
      icon: "ribbon-outline",
      text:
        sub.status === "none"
          ? null
          : `${sub.planShort}${sub.status === "expired" ? "  Expired" : sub.remainingDays != null ? `  ${sub.remainingDays}d left` : ""}`,
    },
  ];
  return (
    <View style={s.card} testID="tenant-business-card">
      <View style={s.head}>
        <View style={s.iconDot}>
          <Ionicons name="business" size={16} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.kicker}>BUSINESS DETAILS</Text>
          <Text style={s.title} numberOfLines={1} testID="tenant-business-name">
            {admin.businessName || admin.name}
          </Text>
        </View>
      </View>
      {rows
        .filter((r) => r.text)
        .map((r) => (
          <View key={r.icon} style={s.row}>
            <Ionicons name={r.icon as any} size={15} color={colors.muted} />
            <Text style={s.rowText} numberOfLines={1}>
              {r.text}
            </Text>
          </View>
        ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  head: { flexDirection: "row", alignItems: "center", marginBottom: spacing.sm },
  iconDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.sm,
  },
  kicker: { fontSize: 11, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 3 },
  rowText: { flex: 1, fontSize: 13, color: colors.onSurfaceSecondary },
});
