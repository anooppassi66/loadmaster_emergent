import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import type { SubPlanInfo } from "./api";

export const fmtRupees = (n: number) =>
  `₹${Math.round(n).toLocaleString("en-IN")}`;

/** "6 months", "1 year", "15 days" — from the plan's own duration. */
export const planValidity = (p: { durationValue: number; durationUnit: string }) => {
  const unit = p.durationUnit.replace(/s$/, "");
  return `${p.durationValue} ${unit}${p.durationValue === 1 ? "" : "s"}`;
};

const perMonth = (p: SubPlanInfo) => {
  const months =
    p.durationUnit === "years"
      ? p.durationValue * 12
      : p.durationUnit === "months"
        ? p.durationValue
        : p.days / 30;
  return p.price > 0 && months >= 2 ? `${fmtRupees(p.price / months)}/month` : null;
};

/** Bottom sheet listing the subscription plans (prices come from the
 *  backend). The user taps a card to select it, then "Select Plan". */
export function PlanPickerSheet({
  visible,
  plans,
  loading,
  error,
  onRetry,
  initial,
  onClose,
  onSelect,
}: {
  visible: boolean;
  plans: SubPlanInfo[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  initial: string;
  onClose: () => void;
  onSelect: (p: SubPlanInfo) => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [picked, setPicked] = useState<string | null>(null);
  const sel = picked ?? initial;
  const setSel = setPicked;
  const close = () => {
    setPicked(null);
    onClose();
  };
  const chosen = plans.find((p) => p.key === sel);

  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={close}
    >
      <Pressable style={styles.backdrop} onPress={close} />
      <View
        testID="plan-sheet"
        style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
      >
        <View style={styles.grabber} />
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Select Subscription Plan</Text>
            <Text style={styles.subtitle}>Choose a plan that suits your business</Text>
          </View>
          <Pressable
            testID="plan-sheet-close"
            onPress={close}
            hitSlop={8}
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={20} color={colors.onSurface} />
          </Pressable>
        </View>

        <ScrollView style={{ maxHeight: winH * 0.62 }} bounces={false}>
          {loading ? (
            <ActivityIndicator color={colors.brandPrimary} style={{ marginVertical: spacing.xl }} />
          ) : error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable testID="plan-retry" onPress={onRetry} style={styles.retryBtn}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            plans.map((p) => {
              const active = p.key === sel;
              const pm = perMonth(p);
              return (
                <Pressable
                  key={p.key}
                  testID={`plan-option-${p.key}`}
                  onPress={() => setSel(p.key)}
                  style={({ pressed }) => [
                    styles.card,
                    active && styles.cardActive,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.name}>{p.displayName}</Text>
                      {p.recommended ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>Recommended</Text>
                        </View>
                      ) : null}
                      {p.badge ? (
                        <View style={[styles.badge, styles.badgeAlt]}>
                          <Text style={[styles.badgeText, styles.badgeAltText]}>{p.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    {p.description ? <Text style={styles.tagline}>{p.description}</Text> : null}
                    {[`Valid for ${planValidity(p)}`, ...p.features].map((f) => (
                      <View key={f} style={styles.featRow}>
                        <Ionicons name="checkmark" size={14} color={colors.success} />
                        <Text style={styles.featText}>{f}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={styles.priceCol}>
                    <Ionicons
                      name={active ? "radio-button-on" : "radio-button-off"}
                      size={22}
                      color={active ? colors.brandPrimary : colors.muted}
                    />
                    <Text style={styles.price}>{fmtRupees(p.price)}</Text>
                    <Text style={styles.priceHint}>
                      {pm ? `(${pm})` : `for ${planValidity(p)}`}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>

        <Pressable
          testID="plan-select"
          disabled={!chosen}
          onPress={() => {
            if (!chosen) return;
            setPicked(null);
            onSelect(chosen);
          }}
          style={({ pressed }) => [
            styles.selectBtn,
            !chosen && { opacity: 0.5 },
            pressed && { opacity: 0.9 },
          ]}
        >
          <Text style={styles.selectText}>Select Plan</Text>
        </Pressable>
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
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  headRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: spacing.md },
  title: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  subtitle: { fontSize: 13, color: colors.muted, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  card: {
    flexDirection: "row",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
  },
  cardActive: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  badge: {
    backgroundColor: colors.successBg,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 10.5, fontWeight: "800", color: colors.success },
  badgeAlt: { backgroundColor: "#EDE9FE" },
  badgeAltText: { color: "#6D28D9" },
  tagline: { fontSize: 12, color: colors.muted, marginTop: 2, marginBottom: 6 },
  featRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  featText: { fontSize: 12.5, color: colors.onSurfaceSecondary },
  priceCol: { alignItems: "flex-end", justifyContent: "space-between", minWidth: 92 },
  price: { fontSize: 20, fontWeight: "900", color: colors.onSurface, marginTop: spacing.sm },
  priceHint: { fontSize: 11.5, color: colors.muted },
  errorBox: { alignItems: "center", paddingVertical: spacing.lg, gap: spacing.sm },
  errorText: { color: colors.error, fontSize: 13, textAlign: "center" },
  retryBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
  },
  retryText: { color: colors.brandPrimary, fontWeight: "800" },
  selectBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    paddingVertical: 15,
    alignItems: "center",
  },
  selectText: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
});
