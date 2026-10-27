import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button } from "../src/ui";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import {
  apiGetSubscriptionPlans,
  apiPlanAudit,
  apiUpdatePlan,
  plansForBiz,
  type PlanAuditItem,
  type SubPlanInfo,
} from "../src/api";
import { fmtRupees, planValidity } from "../src/PlanPickerSheet";
import { PlanEditSheet } from "../src/PlanEditSheet";

const ACTION_LABEL: Record<PlanAuditItem["action"], string> = {
  create: "Plan added",
  update: "Plan edited",
  price_change: "Price changed",
  enable: "Plan shown",
  disable: "Plan hidden",
};

const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const fmtVal = (k: string, v: any) =>
  v == null || v === "" ? "—" : k === "price" ? fmtRupees(Number(v)) : Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v);

const BIZ_TABS: { key: NonNullable<SubPlanInfo["businessType"]>; label: string }[] = [
  { key: "vehicle_owner", label: "Vehicle Owner" },
  { key: "material_supplier", label: "Material Supplier" },
  { key: "both", label: "Both" },
];

/** Super Admin: manage the subscription plans shown on Registration. */
export default function SubscriptionPlansScreen() {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<"plans" | "history">("plans");
  // Each Business Type has its own independent plans & prices.
  const [biz, setBiz] = useState<NonNullable<SubPlanInfo["businessType"]>>("vehicle_owner");
  const [allPlans, setPlans] = useState<SubPlanInfo[]>([]);
  const plans = plansForBiz(allPlans, biz);
  const [audit, setAudit] = useState<PlanAuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<{ open: boolean; plan: SubPlanInfo | null }>({ open: false, plan: null });

  const load = useCallback(async () => {
    try {
      const [p, a] = await Promise.all([apiGetSubscriptionPlans(true), apiPlanAudit()]);
      setPlans(p.plans);
      setAudit(a.items);
    } catch (e: any) {
      toast.show(e?.message || "Couldn't load plans. Check your internet.", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const toggle = async (p: SubPlanInfo) => {
    try {
      await apiUpdatePlan(p.key, { enabled: !p.enabled });
      toast.success(p.enabled ? `${p.displayName} hidden` : `${p.displayName} shown`);
      load();
    } catch (e: any) {
      toast.show(e?.message || "Could not update", "error");
    }
  };

  if (user?.role !== "super_admin") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader title="Subscription Plans" subtitle="Super Admin only" />
        <View style={styles.empty}>
          <Ionicons name="lock-closed" size={36} color={colors.muted} />
          <Text style={styles.emptyText}>Only the Super Admin can manage plans.</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Subscription Plans" subtitle="Shown on the Registration page" />
      <View style={styles.tabs}>
        {(["plans", "history"] as const).map((t) => (
          <Pressable
            key={t}
            testID={`plans-tab-${t}`}
            onPress={() => setTab(t)}
            style={[styles.tab, tab === t && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === "plans" ? `Plans (${allPlans.length})` : "Change History"}
            </Text>
          </Pressable>
        ))}
      </View>
      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}>
          {tab === "plans" ? (
            <>
              <View style={styles.bizTabs}>
                {BIZ_TABS.map((b) => (
                  <Pressable
                    key={b.key}
                    testID={`plans-biz-${b.key}`}
                    onPress={() => setBiz(b.key)}
                    style={[styles.bizTab, biz === b.key && styles.bizTabActive]}
                  >
                    <Text
                      numberOfLines={2}
                      style={[styles.bizTabText, biz === b.key && styles.bizTabTextActive]}
                    >
                      {b.label} ({plansForBiz(allPlans, b.key).length})
                    </Text>
                  </Pressable>
                ))}
              </View>
              {plans.length === 0 ? (
                <Text style={styles.note}>No plans for this Business Type yet. Tap “+ Add New Plan”.</Text>
              ) : null}
              {plans.map((p) => (
                <Pressable
                  key={p.key}
                  testID={`plan-row-${p.key}`}
                  onPress={() => setEdit({ open: true, plan: p })}
                  style={({ pressed }) => [styles.card, !p.enabled && styles.cardHidden, pressed && { opacity: 0.9 }]}
                >
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name}>{p.displayName}</Text>
                      {p.recommended ? (
                        <View style={styles.recPill}>
                          <Text style={styles.recText}>Recommended</Text>
                        </View>
                      ) : null}
                      {p.badge ? (
                        <View style={[styles.recPill, { backgroundColor: "#EDE9FE" }]}>
                          <Text style={[styles.recText, { color: "#6D28D9" }]}>{p.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.meta}>
                      {fmtRupees(p.price)} · {planValidity(p)}
                      {p.name !== p.displayName ? ` · ${p.name}` : ""}
                    </Text>
                    {p.description ? (
                      <Text style={styles.desc} numberOfLines={1}>{p.description}</Text>
                    ) : null}
                  </View>
                  <Pressable
                    testID={`plan-toggle-${p.key}`}
                    onPress={() => toggle(p)}
                    hitSlop={6}
                    style={[styles.pill, p.enabled ? styles.pillOn : styles.pillOff]}
                  >
                    <Text style={[styles.pillText, { color: p.enabled ? colors.success : colors.muted }]}>
                      {p.enabled ? "Shown" : "Hidden"}
                    </Text>
                  </Pressable>
                </Pressable>
              ))}
              <Text style={styles.note}>
                Each Business Type has its own plans — changing a price here does not
                change the other types. Price changes apply only to new subscriptions.
                Active users keep the price and duration they were given.
              </Text>
            </>
          ) : audit.length === 0 ? (
            <Text style={styles.note}>No changes yet.</Text>
          ) : (
            audit.map((a) => (
              <View key={a.id} style={styles.auditRow} testID={`audit-${a.id}`}>
                <View style={styles.auditHead}>
                  <Text style={styles.auditTitle}>
                    {ACTION_LABEL[a.action] || a.action} · {a.planName}
                  </Text>
                  <Text style={styles.auditWhen}>{fmtWhen(a.at)}</Text>
                </View>
                {a.action !== "create"
                  ? Object.entries(a.changes || {}).map(([k, [from, to]]) => (
                      <Text key={k} style={styles.auditChange}>
                        {k}: {fmtVal(k, from)} → {fmtVal(k, to)}
                      </Text>
                    ))
                  : null}
                {a.actorName ? <Text style={styles.auditBy}>by {a.actorName}</Text> : null}
              </View>
            ))
          )}
        </ScrollView>
      )}
      {tab === "plans" ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="plans-add"
            label={`+ Add New Plan · ${BIZ_TABS.find((b) => b.key === biz)?.label}`}
            onPress={() => setEdit({ open: true, plan: null })}
            fullWidth
          />
        </View>
      ) : null}
      <PlanEditSheet
        visible={edit.open}
        plan={edit.plan}
        businessType={biz}
        onClose={() => setEdit({ open: false, plan: null })}
        onSaved={() => {
          setEdit({ open: false, plan: null });
          load();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
  },
  tabActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  tabText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  tabTextActive: { color: "#FFFFFF" },
  bizTabs: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
    marginBottom: spacing.md,
  },
  bizTab: { flex: 1, minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: radius.sm, paddingHorizontal: 4 },
  bizTabActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  bizTabText: { fontSize: 11.5, fontWeight: "700", color: colors.muted, textAlign: "center" },
  bizTabTextActive: { color: colors.brandPrimary, fontWeight: "800" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  cardHidden: { opacity: 0.6 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  recPill: { backgroundColor: colors.successBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  recText: { fontSize: 10.5, fontWeight: "800", color: colors.success },
  meta: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2 },
  desc: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pill: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  pillOn: { backgroundColor: colors.successBg, borderColor: colors.successBg },
  pillOff: { backgroundColor: colors.surfaceTertiary, borderColor: colors.border },
  pillText: { fontSize: 12, fontWeight: "800" },
  note: { fontSize: 12, color: colors.muted, marginTop: spacing.sm, lineHeight: 17 },
  auditRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  auditHead: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  auditTitle: { flex: 1, fontSize: 13, fontWeight: "800", color: colors.onSurface },
  auditWhen: { fontSize: 11, color: colors.muted },
  auditChange: { fontSize: 12, color: colors.onSurfaceSecondary, marginTop: 3 },
  auditBy: { fontSize: 11, color: colors.muted, marginTop: 4 },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  empty: { alignItems: "center", marginTop: spacing.xl, gap: spacing.sm },
  emptyText: { color: colors.muted, fontSize: 14 },
});
