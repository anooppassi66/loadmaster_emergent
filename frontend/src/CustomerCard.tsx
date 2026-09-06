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

export function CustomerCard({
  name,
  phone,
  tripCount,
  net,
  onPress,
  onMore,
  testID,
}: {
  name: string;
  phone?: string;
  tripCount: number;
  net: number; // positive => will give, negative => advance
  onPress: () => void;
  onMore?: () => void;
  testID?: string;
}) {
  const seed = name || "?";
  const avatar = pickAvatarColor(seed);
  const positive = net >= 0;
  const balanceBg = positive ? colors.errorBg : colors.successBg;
  const balanceFg = positive ? colors.error : colors.success;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
    >
      <View style={styles.top}>
        <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
          <Text style={[styles.avatarText, { color: avatar.fg }]}>
            {seed.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {phone ? (
            <Pressable
              testID={testID ? `${testID}-call` : undefined}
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
        </View>
        {onMore ? (
          <Pressable
            testID={testID ? `${testID}-more` : undefined}
            onPress={(e) => {
              e.stopPropagation?.();
              onMore();
            }}
            hitSlop={8}
            style={styles.moreBtn}
          >
            <Ionicons
              name="ellipsis-horizontal"
              size={18}
              color={colors.onSurfaceSecondary}
            />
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
        <View style={[styles.balancePill, { backgroundColor: balanceBg }]}>
          <Text style={[styles.balanceLabel, { color: balanceFg }]}>
            {positive ? "WILL GIVE" : "ADVANCE"}
          </Text>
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
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  name: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phone: {
    fontSize: 13,
    color: colors.brandPrimary,
    fontWeight: "700",
    marginTop: 2,
  },
  phoneMuted: { fontSize: 12, color: colors.muted, marginTop: 2 },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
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
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  tripPillText: {
    fontSize: 12,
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
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  balanceLabel: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  balanceValue: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "900",
  },
});
