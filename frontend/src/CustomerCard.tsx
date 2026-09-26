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
  if (diff < 86400 * 7) {
    const d = Math.floor(diff / 86400);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  }
  if (diff < 86400 * 30) {
    const w = Math.floor(diff / (86400 * 7));
    return `${w} week${w === 1 ? "" : "s"} ago`;
  }
  if (diff < 86400 * 365) {
    const mo = Math.floor(diff / (86400 * 30));
    return `${mo} month${mo === 1 ? "" : "s"} ago`;
  }
  const y = Math.floor(diff / (86400 * 365));
  return `${y} year${y === 1 ? "" : "s"} ago`;
}

export function CustomerCard({
  name,
  phone,
  gstin,
  tripCount,
  invoiceCount = 0,
  pendingGstCount = 0,
  net,
  lastActivity,
  onPress,
  onMore,
  testID,
}: {
  name: string;
  phone?: string;
  /** Customer GST number — shows a GST tag beside the name + the number below. */
  gstin?: string;
  tripCount: number;
  /** Billed invoice items — 1 item counts as 1 trip in the count pill. */
  invoiceCount?: number;
  /** Trips waiting to be converted to a GST invoice — amber notification
   *  pill on the card (GST customers only). */
  pendingGstCount?: number;
  net: number; // positive => will give (customer owes us), negative => advance
  lastActivity?: string;
  onPress: () => void;
  onMore?: () => void;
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
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {gstin ? (
              <View
                style={styles.gstTag}
                testID={testID ? `${testID}-gst-tag` : undefined}
              >
                <Text style={styles.gstTagText}>GST</Text>
              </View>
            ) : null}
          </View>
          {phone ? (
            <Text
              testID={testID ? `${testID}-phone` : undefined}
              style={styles.phone}
              numberOfLines={1}
            >
              {phone}
            </Text>
          ) : (
            <Text style={styles.phoneMuted}>No phone on file</Text>
          )}
          {gstin ? (
            <Text
              style={styles.gstinText}
              numberOfLines={1}
              testID={testID ? `${testID}-gstin` : undefined}
            >
              GSTIN {gstin}
            </Text>
          ) : null}
          {rel ? (
            <View style={styles.updatedRow}>
              <Text style={styles.updatedText} numberOfLines={1}>
                {rel}
              </Text>
              {gstin && pendingGstCount > 0 ? (
                <View
                  style={styles.gstPendingPill}
                  testID={testID ? `${testID}-gst-pending` : undefined}
                >
                  <Ionicons name="alert-circle" size={11} color="#B45309" />
                  <Text style={styles.gstPendingText}>
                    {pendingGstCount} GST Pending
                  </Text>
                </View>
              ) : null}
            </View>
          ) : gstin && pendingGstCount > 0 ? (
            <View style={styles.updatedRow}>
              <View
                style={styles.gstPendingPill}
                testID={testID ? `${testID}-gst-pending` : undefined}
              >
                <Ionicons name="alert-circle" size={11} color="#B45309" />
                <Text style={styles.gstPendingText}>
                  {pendingGstCount} GST Pending
                </Text>
              </View>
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
              <Ionicons name="call" size={18} color="#16A34A" />
            </View>
          </Pressable>
        ) : null}

        {/* More menu button */}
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
            <Ionicons name="ellipsis-vertical" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.bottom}>
        <View style={styles.tripPill}>
          <MaterialCommunityIcons name="truck" size={13} color={colors.brand} />
          <Text style={styles.tripPillText}>
            {(() => {
              // 1 invoice item = 1 trip in the count.
              const total = tripCount + invoiceCount;
              return `${total} ${total === 1 ? "trip" : "trips"}`;
            })()}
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
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  gstTag: {
    backgroundColor: "#DBEAFE",
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  gstTagText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#1E40AF",
    letterSpacing: 0.6,
  },
  gstinText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    marginTop: 2,
    letterSpacing: 0.3,
  },
  phone: {
    fontSize: 12,
    color: colors.brandPrimary,
    fontWeight: "800",
    marginTop: 2,
  },
  phoneMuted: { fontSize: 11, color: colors.muted, marginTop: 2 },
  updatedText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  updatedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 3,
  },
  callWrap: { alignItems: "center", gap: 2, marginLeft: 4 },
  callBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DCFCE7",
  },
  callLabel: {
    fontSize: 10,
    color: "#16A34A",
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
    marginLeft: 4,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: spacing.xs,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: 2,
  },
  tripPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  tripPillText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.2,
  },
  gstPendingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#F59E0B",
  },
  gstPendingText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#B45309",
    letterSpacing: 0.2,
  },
  balancePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.pill,
    gap: spacing.xs,
  },
  balanceLabel: {
    fontSize: 10,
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
    fontSize: 13,
    fontWeight: "900",
  },
});
