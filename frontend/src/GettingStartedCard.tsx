import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

type Step = { key: string; label: string; done: boolean; route: string };

/** New Admin's first steps on Home. Disappears once every step is done. */
export function GettingStartedCard({
  businessDone,
  customers,
  vehicles,
  trips,
  showVehicles,
}: {
  businessDone: boolean;
  customers: number;
  vehicles: number;
  trips: number;
  showVehicles: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const steps: Step[] = [
    { key: "business", label: "Add business details", done: businessDone, route: "/business-setup" },
    { key: "customer", label: "Add your first customer", done: customers > 0, route: "/add-customer" },
    ...(showVehicles ? [{ key: "vehicle", label: "Add a vehicle", done: vehicles > 0, route: "/add-vehicle" }] : []),
    { key: "trip", label: "Create your first trip", done: trips > 0, route: "/create-new-trip" },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (!left) return null;
  const next = steps.find((x) => !x.done)!;

  const doneCount = steps.length - left;

  // Compact one-line card; tap to see the remaining steps (done ones hidden).
  return (
    <View style={s.card} testID="getting-started">
      <Pressable
        testID="getting-started-toggle"
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.head, pressed && { opacity: 0.8 }]}
      >
        <View style={s.icon}>
          <Ionicons name="rocket-outline" size={18} color={colors.brand} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>
            {["Setup", " ", `${doneCount}/${steps.length}`]}
          </Text>
          <Text style={s.next} numberOfLines={1}>
            {["Next", ": ", next.label]}
          </Text>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      <View style={s.bar}>
        <View style={[s.fill, { width: `${(doneCount / steps.length) * 100}%` }]} />
      </View>
      {open && steps.filter((st) => !st.done).map((st) => (
        <Pressable
          key={st.key}
          testID={`getting-started-${st.key}`}
          disabled={st.done}
          onPress={() => router.push(st.route as any)}
          style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
        >
          <Ionicons
            name={st.done ? "checkmark-circle" : "ellipse-outline"}
            size={22}
            color={st.done ? colors.success : st.key === next.key ? colors.brand : colors.muted}
          />
          <Text style={[s.label, st.done && s.labelDone, st.key === next.key && s.labelNext]}>{st.label}</Text>
          {!st.done ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginBottom: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  icon: { width: 36, height: 36, borderRadius: 10, backgroundColor: colors.brandNavyTint, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  next: { marginTop: 1, fontSize: 12, color: colors.muted, fontWeight: "500" },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.surfaceTertiary, marginTop: spacing.xs, marginBottom: spacing.xs, overflow: "hidden" },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.brand },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48 },
  label: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  labelDone: { color: colors.muted, textDecorationLine: "line-through" },
  labelNext: { color: colors.brand, fontWeight: "800" },
});
