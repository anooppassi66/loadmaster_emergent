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
  const steps: Step[] = [
    { key: "business", label: "Add business details", done: businessDone, route: "/business-setup" },
    { key: "customer", label: "Add your first customer", done: customers > 0, route: "/add-customer" },
    ...(showVehicles ? [{ key: "vehicle", label: "Add a vehicle", done: vehicles > 0, route: "/add-vehicle" }] : []),
    { key: "trip", label: "Create your first trip", done: trips > 0, route: "/create-new-trip" },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (!left) return null;
  const next = steps.find((x) => !x.done)!;

  return (
    <View style={s.card} testID="getting-started">
      <View style={s.head}>
        <Text style={s.title}>Get Started</Text>
        <Text style={s.count}>
          {steps.length - left}/{steps.length}
        </Text>
      </View>
      <View style={s.bar}>
        <View style={[s.fill, { width: `${((steps.length - left) / steps.length) * 100}%` }]} />
      </View>
      {steps.map((st) => (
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
  card: { marginHorizontal: spacing.md, marginTop: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  count: { fontSize: 13, fontWeight: "700", color: colors.muted },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceTertiary, marginTop: spacing.sm, marginBottom: spacing.xs, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.brand },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48 },
  label: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  labelDone: { color: colors.muted, textDecorationLine: "line-through" },
  labelNext: { color: colors.brand, fontWeight: "800" },
});
