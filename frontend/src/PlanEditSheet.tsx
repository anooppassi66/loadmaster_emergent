import { useLoadingPopup } from "./globalLoading";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { Button, Field } from "./ui";
import { useToast } from "./Toast";
import { apiCreatePlan, apiUpdatePlan, type SubPlanInfo, type SubPlanInput } from "./api";

type Unit = SubPlanInfo["durationUnit"];
const UNITS: { key: Unit; label: string }[] = [
  { key: "days", label: "Days" },
  { key: "months", label: "Months" },
  { key: "years", label: "Years" },
];

type Form = {
  name: string;
  displayName: string;
  price: string;
  durationValue: string;
  durationUnit: Unit;
  description: string;
  features: string;
  badge: string;
  recommended: boolean;
  enabled: boolean;
};

const toForm = (p: SubPlanInfo | null): Form => ({
  name: p?.name || "",
  displayName: p?.displayName || "",
  price: p ? String(p.price) : "",
  durationValue: p ? String(p.durationValue) : "",
  durationUnit: p?.durationUnit || "months",
  description: p?.description || "",
  features: (p?.features || []).join("\n"),
  badge: p?.badge || "",
  recommended: !!p?.recommended,
  enabled: p ? p.enabled : true,
});

/** Add / edit one subscription plan (Super Admin). */
export function PlanEditSheet(props: {
  visible: boolean;
  plan: SubPlanInfo | null;
  /** Business Type a NEW plan is created for. */
  businessType: NonNullable<SubPlanInfo["businessType"]>;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Remount the form for each plan so it starts from that plan's values.
  if (!props.visible) return null;
  return <PlanEditForm key={props.plan?.key || "new"} {...props} />;
}

function PlanEditForm({
  plan,
  businessType,
  onClose,
  onSaved,
}: {
  plan: SubPlanInfo | null;
  businessType: NonNullable<SubPlanInfo["businessType"]>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [f, setF] = useState<Form>(() => toForm(plan));
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  const set = (v: Partial<Form>) => {
    setF((x) => ({ ...x, ...v }));
    // Clear the error of any field the user just edited.
    setErrors((e) => {
      const n = { ...e };
      for (const k of Object.keys(v)) delete n[k as keyof Form];
      return n;
    });
  };

  const save = async () => {
    const e: typeof errors = {};
    const price = Number(f.price);
    const dur = parseInt(f.durationValue, 10);
    if (!f.name.trim()) e.name = "Enter a plan name";
    if (f.price.trim() === "" || isNaN(price) || price < 0) e.price = "Enter a valid price (0 for free)";
    if (!dur || dur < 1) e.durationValue = "Required";
    setErrors(e);
    if (Object.keys(e).length) return;
    const body: SubPlanInput = {
      name: f.name.trim(),
      displayName: f.displayName.trim() || f.name.trim(),
      price,
      durationValue: dur,
      durationUnit: f.durationUnit,
      description: f.description.trim(),
      features: f.features.split("\n").map((s) => s.trim()).filter(Boolean),
      badge: f.badge.trim(),
      recommended: f.recommended,
      enabled: f.enabled,
    };
    setSaving(true);
    try {
      if (plan) await apiUpdatePlan(plan.key, body);
      else await apiCreatePlan({ ...body, businessType });
      toast.success(plan ? "Plan updated" : "Plan added");
      onSaved();
    } catch (err: any) {
      toast.show(err?.message || "Could not save plan", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View testID="plan-edit-sheet" style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.headRow}>
          <Text style={styles.title}>{plan ? "Edit Plan" : "Add New Plan"}</Text>
          <Pressable testID="plan-edit-close" onPress={onClose} hitSlop={8} style={styles.closeBtn}>
            <Ionicons name="close" size={20} color={colors.onSurface} />
          </Pressable>
        </View>
        <KeyboardAwareScrollView
          bottomOffset={16}
          style={{ flexGrow: 0 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Field
            testID="plan-f-name"
            label="Plan name *"
            placeholder="e.g. 3 Months"
            value={f.name}
            onChangeText={(v) => set({ name: v })}
            error={errors.name}
          />
          <Field
            testID="plan-f-display"
            label="Display name (shown on Registration)"
            placeholder="Same as plan name"
            value={f.displayName}
            onChangeText={(v) => set({ displayName: v })}
          />
          <Field
            testID="plan-f-price"
            label="Price (₹) *"
            placeholder="0 for Free Trial"
            value={f.price}
            onChangeText={(v) => set({ price: v.replace(/[^\d.]/g, "") })}
            keyboardType="decimal-pad"
            error={errors.price}
          />
          <Text style={styles.label}>Duration *</Text>
          <View style={styles.durRow}>
            <View style={{ width: 96 }}>
              <Field
                testID="plan-f-duration"
                label=""
                placeholder="6"
                value={f.durationValue}
                onChangeText={(v) => set({ durationValue: v.replace(/\D/g, "").slice(0, 4) })}
                keyboardType="number-pad"
                error={errors.durationValue}
              />
            </View>
            <View style={styles.unitRow}>
              {UNITS.map((u) => (
                <Pressable
                  key={u.key}
                  testID={`plan-f-unit-${u.key}`}
                  onPress={() => set({ durationUnit: u.key })}
                  style={[styles.unit, f.durationUnit === u.key && styles.unitActive]}
                >
                  <Text style={[styles.unitText, f.durationUnit === u.key && styles.unitTextActive]}>
                    {u.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <Field
            testID="plan-f-desc"
            label="Description"
            placeholder="e.g. Best for growing businesses"
            value={f.description}
            onChangeText={(v) => set({ description: v })}
          />
          <Field
            testID="plan-f-features"
            label="Features (one per line)"
            placeholder={"All features included\nPriority support"}
            value={f.features}
            onChangeText={(v) => set({ features: v })}
            multiline
            style={{ minHeight: 72, textAlignVertical: "top" }}
          />
          <Field
            testID="plan-f-badge"
            label="Badge (optional)"
            placeholder="e.g. Most Popular"
            value={f.badge}
            onChangeText={(v) => set({ badge: v })}
          />
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Recommended plan</Text>
              <Text style={styles.switchHint}>Only one plan can be recommended</Text>
            </View>
            <Switch
              testID="plan-f-recommended"
              value={f.recommended}
              onValueChange={(v) => set({ recommended: v })}
              trackColor={{ true: colors.brandPrimary, false: colors.border }}
            />
          </View>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Show on Registration</Text>
              <Text style={styles.switchHint}>Turn off to hide it from new users</Text>
            </View>
            <Switch
              testID="plan-f-enabled"
              value={f.enabled}
              onValueChange={(v) => set({ enabled: v })}
              trackColor={{ true: colors.brandPrimary, false: colors.border }}
            />
          </View>
        </KeyboardAwareScrollView>
        <View style={{ marginTop: spacing.sm }}>
          <Button
            testID="plan-f-save"
            label={plan ? "Update Plan" : "Add Plan"}
            onPress={save}
            disabled={saving}
            fullWidth
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "92%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  headRow: { flexDirection: "row", alignItems: "center", marginBottom: spacing.md },
  title: { flex: 1, fontSize: 18, fontWeight: "800", color: colors.onSurface },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  label: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary, marginBottom: 6 },
  durRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  unitRow: { flex: 1, flexDirection: "row", gap: 6 },
  unit: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  unitActive: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  unitText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  unitTextActive: { color: colors.brandPrimary },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  switchTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  switchHint: { fontSize: 12, color: colors.muted },
});
