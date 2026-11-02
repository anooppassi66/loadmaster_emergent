import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { summarizeSubscription } from "./SubscriptionManager";
import { SUBSCRIPTION_PLANS, type User } from "./types";
import { colors, radius, spacing } from "./theme";

export type SubFilter = "all" | "free" | "monthly" | "six" | "year" | "three" | "expired";

export const SUB_FILTERS: { key: SubFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "free", label: "Free" },
  { key: "monthly", label: "Monthly" },
  { key: "six", label: "6 Months" },
  { key: "year", label: "1 Year" },
  { key: "three", label: "3 Years" },
  { key: "expired", label: "Expired" },
];

/** Bucket a user by their subscription. Expired users go ONLY to "expired". */
export function subBucket(u: User): SubFilter | null {
  if (u.role === "super_admin") return null;
  const s = summarizeSubscription(u);
  if (!s.plan) return null;
  const expT = s.expiresAt ? new Date(s.expiresAt).getTime() : NaN;
  if (!isNaN(expT) && expT <= Date.now()) return "expired";
  const free = s.plan === "trial" || u.subscriptionPrice === 0;
  if (free) return "free";
  const key = String(s.plan);
  const days =
    u.subscriptionDays ??
    SUBSCRIPTION_PLANS.find((p) => p.key === s.plan)?.days ??
    (/3_?year|three/.test(key) ? 1095 : /year/.test(key) ? 365 : /six|6/.test(key) ? 182 : /month/.test(key) ? 30 : 0);
  if (days >= 900) return "three";
  if (days >= 300) return "year";
  if (days >= 120) return "six";
  if (days > 0) return "monthly";
  return null;
}

export function matchesQuery(u: User, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  let digits = t.replace(/\D/g, "");
  if (digits.length > 10) digits = digits.replace(/^(91|0)/, "");
  return (
    (u.name || "").toLowerCase().includes(t) ||
    (u.businessName || "").toLowerCase().includes(t) ||
    (digits.length > 0 && (u.phone || "").replace(/\D/g, "").includes(digits))
  );
}

type Props = {
  query: string;
  onQuery: (q: string) => void;
  filter: SubFilter;
  onFilter: (f: SubFilter) => void;
  counts: Record<SubFilter, number> | null; // null = hide chips
};

export function UserSearchFilter({ query, onQuery, filter, onFilter, counts }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={16} color={colors.muted} />
        <TextInput
          testID="users-search"
          value={query}
          onChangeText={onQuery}
          placeholder="Search name, business or mobile"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query ? (
          <Pressable testID="users-search-clear" onPress={() => onQuery("")} hitSlop={10}>
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {counts ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
          keyboardShouldPersistTaps="handled"
        >
          {SUB_FILTERS.map((f) => {
            const on = filter === f.key;
            const isExp = f.key === "expired";
            return (
              <Pressable
                key={f.key}
                testID={`users-filter-${f.key}`}
                onPress={() => onFilter(f.key)}
                style={({ pressed }) => [
                  styles.chip,
                  on && (isExp ? styles.chipOnExp : styles.chipOn),
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{f.label}</Text>
                <View style={[styles.count, on && styles.countOn]}>
                  <Text style={[styles.countText, on && styles.chipTextOn]}>
                    {counts[f.key]}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md, gap: spacing.sm },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  input: { flex: 1, fontSize: 14, color: colors.onSurface, paddingVertical: 10 },
  chipsRow: { gap: spacing.sm, paddingRight: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipOnExp: { backgroundColor: colors.error, borderColor: colors.error },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.onBrandPrimary },
  count: {
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
  },
  countOn: { backgroundColor: "rgba(255,255,255,0.25)" },
  countText: { fontSize: 11, fontWeight: "800", color: colors.onSurfaceTertiary },
});
