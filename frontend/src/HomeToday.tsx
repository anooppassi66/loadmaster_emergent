import React from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { formatCurrency } from "./store";
import type { Payment, Trip } from "./types";

const scene = require("../assets/images/construction-scene.webp");

function isToday(v?: string): boolean {
  if (!v) return false;
  const d = new Date(v.length <= 10 ? `${v}T00:00:00` : v);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

/** ₹85,400 · ₹1.12L · ₹2.5Cr — fits a third-width cell. */
function compactInr(n: number): string {
  if (n >= 99995e2) return `₹${+(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `₹${+(n / 1e5).toFixed(2)}L`;
  return formatCurrency(Math.round(n)).replace(/\.00$/, "");
}

/** "Today" strip — trips, loads, collection for the current day. */
export function HomeToday({
  trips,
  payments,
  onOpenTrips,
}: {
  trips: Trip[];
  payments: Payment[];
  onOpenTrips: () => void;
}) {
  const t = trips.filter((x) => isToday(x.date) && x.status !== "cancelled" && x.status !== "draft");
  const loads = t.filter((x) => x.status !== "new").reduce((s, x) => s + (Number(x.quantity) || 0), 0);
  const collected = payments.filter((p) => isToday(p.date)).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const cells = [
    { k: "Trips", v: String(t.length), icon: "car-outline" as const },
    { k: "Quantity", v: String(Math.round(loads * 100) / 100), icon: "cube-outline" as const },
    { k: "Collected", v: compactInr(collected), icon: "wallet-outline" as const },
  ];
  return (
    <Pressable testID="home-today-strip" onPress={onOpenTrips} style={({ pressed }) => [s.card, pressed && { opacity: 0.8 }]}>
      {cells.map((c, i) => (
        <View key={c.k} style={[s.cell, i > 0 && s.cellDivider]}>
          <View style={s.kRow}>
            <Ionicons name={c.icon} size={13} color={colors.muted} />
            <Text style={s.k}>{c.k}</Text>
          </View>
          <Text style={s.v} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} testID={`home-today-${c.k.toLowerCase()}`}>
            {c.v}
          </Text>
        </View>
      ))}
    </Pressable>
  );
}

/** Construction illustration for empty states only (not on busy dashboards). */
export function EmptyScene({ title, hint }: { title: string; hint?: string }) {
  return (
    <View style={s.empty} testID="home-empty-scene">
      <Image source={scene} style={s.emptyImg} resizeMode="contain" accessibilityIgnoresInvertColors />
      <Text style={s.emptyTitle}>{title}</Text>
      {hint ? <Text style={s.emptyHint}>{hint}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
  },
  cell: { flex: 1, paddingHorizontal: spacing.md, minWidth: 0 },
  cellDivider: { borderLeftWidth: 1, borderLeftColor: colors.divider },
  kRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  k: { fontSize: 12, color: colors.muted, fontWeight: "500" },
  v: { fontSize: 17, fontWeight: "700", color: colors.onSurface, marginTop: 4 },
  empty: { alignItems: "center", paddingTop: spacing.sm, paddingBottom: spacing.md },
  emptyImg: { width: "100%", height: 120, opacity: 0.95 },
  emptyTitle: { fontSize: 14, fontWeight: "600", color: colors.onSurface, marginTop: spacing.sm },
  emptyHint: { fontSize: 12, color: colors.muted, marginTop: 2, textAlign: "center" },
});
