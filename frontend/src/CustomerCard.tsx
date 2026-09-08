import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import { colors, monoFont, radius, spacing } from "./theme";
import { formatCurrency } from "./store";

const AVATAR_PALETTE: { bg: string; fg: string }[] = [
  { bg: "#DBEAFE", fg: "#1E3A8A" }, // blue
  { bg: "#DCFCE7", fg: "#166534" }, // green
  { bg: "#FEF3C7", fg: "#854D0E" }, // amber
  { bg: "#FCE7F3", fg: "#9D174D" }, // pink
  { bg: "#EDE9FE", fg: "#5B21B6" }, // purple
  { bg: "#CFFAFE", fg: "#155E75" }, // cyan
  { bg: "#FFE4E6", fg: "#9F1239" }, // rose
  { bg: "#F0FDF4", fg: "#065F46" }, // emerald
];

export function pickAvatarColor(seed: string): { bg: string; fg: string } {
  if (!seed) return AVATAR_PALETTE[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[idx];
}

function timeAgo(iso?: string): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (isNaN(t)) return null;
  const now = Date.now();
  const diff = Math.max(0, now - t) / 1000; // sec
  if (diff < 60) return "just now";
  if (diff < 3600) {
    const m = Math.floor(diff / 60);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (diff < 86400) {
    const h = Math.floor(diff / 3600);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  if (diff < 86400 * 30) {
    const d = Math.floor(diff / 86400);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  }
  if (diff < 86400 * 365) {
    const m = Math.floor(diff / (86400 * 30));
    return `${m} month${m === 1 ? "" : "s"} ago`;
  }
  const y = Math.floor(diff / (86400 * 365));
  return `${y} year${y === 1 ? "" : "s"} ago`;
}

export function CustomerCard({
  name,
  phone,
  tripCount,
  net,
  lastActivity,
  onPress,
  testID,
}: {
  name: string;
  phone?: string;
  tripCount: number;
  net: number; // positive => will give (customer owes us), negative => advance
  lastActivity?: string;
  onPress: () => void;
  onMore?: () => void; // kept for API compat; not shown in this design
  testID?: string;
}) {
  const seed = name || "?";
  const avatar = pickAvatarColor(seed);
  const positive = net >= 0;
  const balanceBg = positive ? "#FEE2E2" : "#DCFCE7";
  const balanceFg = positive ? "#DC2626" : "#16A34A";
  const balanceLabel = positive ? "WILL GIVE" : "ADVANCE";
  const rel = timeAgo(lastActivity);

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.92 }]}
    >
      <View style={styles.top}>
        {/* Avatar */}
        <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
          <Text style={[styles.avatarText, { color: avatar.fg }]}>
            {seed.charAt(0).toUpperCase()}
          </Text>
        </View>

        {/* Name / phone / time */}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {phone ? (
            <Pressable
              testID={testID ? `${testID}-phone` : undefined}
              onPress={(e) => {
                e.stopPropagation?.();
                Linking.openURL(`tel:${phone}`);
              }}
              hitSlop={6}
            >
              <Text style={styles.phone} numberOfLines={1}>
                {phone}
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.phoneMuted}>No phone on file</Text>
          )}
          {rel ? (
            <View style={styles.timePill}>
              <Ionicons name="time-outline" size={12} color={colors.muted} />
              <Text style={styles.timeText}>{rel}</Text>
            </View>
          ) : null}
        </View>

        {/* Call button (right side, prominent) */}
        {phone ? (
          <Pressable
            testID={testID ? `${testID}-call` : undefined}
            onPress={(e) => {
              e.stopPropagation?.();
              Linking.openURL(`tel:${phone}`);
            }}
            hitSlop={6}
            style={styles.callWrap}
          >
            <View style={styles.callBtn}>
              <Ionicons name="call" size={22} color="#16A34A" />
            </View>
            <Text style={styles.callLabel}>Call</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.bottom}>
        <View style={styles.tripPill}>
          <MaterialCommunityIcons name="truck" size={16} color={colors.brand} />
          <Text style={styles.tripPillText}>
            {tripCount} {tripCount === 1 ? "trip" : "trips"}
          </Text>
        </View>
        <View
          style={[styles.balancePill, { backgroundColor: balanceBg }]}
          testID={testID ? `${testID}-balance` : undefined}
        >
          <Text style={[styles.balanceLabel, { color: balanceFg }]}>
            {balanceLabel}
          </Text>
          <View
            style={[
              styles.balanceDivider,
              { backgroundColor: `${balanceFg}55` },
            ]}
          />
          <Text style={[styles.balanceValue, { color: balanceFg }]}>
            {formatCurrency(Math.abs(net))}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  name: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phone: {
    fontSize: 14,
    color: colors.brandPrimary,
    fontWeight: "800",
    marginTop: 2,
  },
  phoneMuted: { fontSize: 12, color: colors.muted, marginTop: 2 },
  timePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.surfaceSecondary,
  },
  timeText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
  callWrap: { alignItems: "center", gap: 2, marginLeft: 6 },
  callBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DCFCE7",
  },
  callLabel: {
    fontSize: 11,
    color: "#16A34A",
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: spacing.sm,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  tripPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  tripPillText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.2,
  },
  balancePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.pill,
    gap: spacing.sm,
  },
  balanceLabel: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  balanceDivider: {
    width: 1.5,
    alignSelf: "stretch",
    marginVertical: 2,
  },
  balanceValue: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
  },
});
