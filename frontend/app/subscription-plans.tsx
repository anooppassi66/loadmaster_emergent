import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { apiGetSubscriptionPlans, apiSaveSubscriptionPlans, type SubPlanInfo } from "../src/api";
import { planValidity } from "../src/PlanPickerSheet";

type Draft = Omit<SubPlanInfo, "price" | "features"> & { price: string; features: string };

/** Super Admin: edit the plans + prices shown on the Registration page. */
export default function SubscriptionPlansScreen() {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await apiGetSubscriptionPlans();
        setDrafts(
          r.plans.map((p) => ({ ...p, price: String(p.price), features: p.features.join("\n") })),
        );
      } catch {
        toast.show("Couldn't load plans. Check your internet.", "error");
      } finally {
        setLoading(false);
      }
    })();
  }, [toast]);

  const patch = (key: string, v: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...v } : d)));

  const save = async () => {
    for (const d of drafts) {
      const n = Number(d.price);
      if (!d.name.trim()) return toast.show("Plan name can't be empty", "error");
      if (d.price.trim() === "" || isNaN(n) || n < 0)
        return toast.show(`Enter a valid price for ${d.name}`, "error");
    }
    setSaving(true);
    try {
      await apiSaveSubscriptionPlans(
        drafts.map(({ days: _d, ...d }) => ({
          ...d,
          price: Number(d.price),
          features: d.features.split("\n").map((f) => f.trim()).filter(Boolean),
        })),
      );
      toast.success("Plans saved");
    } catch (e: any) {
      toast.show(e?.message || "Could not save plans", "error");
    } finally {
      setSaving(false);
    }
  };

  if (user?.role !== "super_admin") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader title="Subscription Plans" subtitle="Super Admin only" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Subscription Plans" subtitle="Prices shown on Registration" />
      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <KeyboardAwareScrollView
          bottomOffset={16}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          {drafts.map((d) => (
            <View key={d.key} style={styles.card} testID={`plan-edit-${d.key}`}>
              <View style={styles.headRow}>
                <Text style={styles.cardTitle}>
                  {d.name || d.key} · {planValidity(d.days)}
                </Text>
                <Pressable
                  testID={`plan-enabled-${d.key}`}
                  onPress={() => patch(d.key, { enabled: !d.enabled })}
                  style={[styles.pill, d.enabled ? styles.pillOn : styles.pillOff]}
                >
                  <Text style={[styles.pillText, { color: d.enabled ? colors.success : colors.muted }]}>
                    {d.enabled ? "Shown" : "Hidden"}
                  </Text>
                </Pressable>
              </View>
              <Field
                testID={`plan-name-${d.key}`}
                label="Plan name"
                value={d.name}
                onChangeText={(v) => patch(d.key, { name: v })}
              />
              <Field
                testID={`plan-price-${d.key}`}
                label="Price (₹)"
                value={d.price}
                onChangeText={(v) => patch(d.key, { price: v.replace(/[^\d.]/g, "") })}
                keyboardType="decimal-pad"
              />
              <Field
                testID={`plan-tagline-${d.key}`}
                label="Short description"
                value={d.tagline || ""}
                onChangeText={(v) => patch(d.key, { tagline: v })}
              />
              <Field
                testID={`plan-badge-${d.key}`}
                label="Badge (optional)"
                placeholder="e.g. Most Popular"
                value={d.badge || ""}
                onChangeText={(v) => patch(d.key, { badge: v })}
              />
              <Field
                testID={`plan-features-${d.key}`}
                label="Features (one per line, max 5)"
                value={d.features}
                onChangeText={(v) => patch(d.key, { features: v })}
                multiline
                style={{ minHeight: 72, textAlignVertical: "top" }}
              />
            </View>
          ))}
        </KeyboardAwareScrollView>
      )}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        <Button testID="plans-save" label={saving ? "Saving…" : "Save Plans"} onPress={save} disabled={saving || loading} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface, flex: 1 },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  pillOn: { backgroundColor: colors.successBg, borderColor: colors.successBg },
  pillOff: { backgroundColor: colors.surfaceTertiary, borderColor: colors.border },
  pillText: { fontSize: 12, fontWeight: "800" },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
