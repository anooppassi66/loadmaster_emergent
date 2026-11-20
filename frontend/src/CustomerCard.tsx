import React from "react";
import {
  Linking,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";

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


/** Compact "1h ago" style for the one-line meta row. */
function shortAgo(rel: string | null): string | null {
  if (!rel) return null;
  if (rel === "just now") return rel;
  const m = rel.match(/^(\d+) (minute|hour|day|week|month|year)/);
  if (!m) return rel;
  const unit = { minute: "m", hour: "h", day: "d", week: "w", month: "mo", year: "y" }[m[2] as "minute"];
  return `${m[1]}${unit} ago`;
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
  hideGstTag,
}: {
  name: string;
  phone?: string;
  /** Customer GST number — shows a GST tag beside the name. */
  gstin?: string;
  tripCount: number;
  /** Billed invoice items — 1 item counts as 1 trip in the count. */
  invoiceCount?: number;
  /** Trips waiting to be converted to a GST invoice (GST customers only). */
  pendingGstCount?: number;
  net: number; // positive => will give (customer owes us), negative => advance
  lastActivity?: string;
  onPress: () => void;
  /** Opened by long-press on the card. */
  onMore?: () => void;
  testID?: string;
  /** Hide the GST tag (list is already a GST-only tab). */
  hideGstTag?: boolean;
}) {
  const seed = name || "?";
  const avatar = pickAvatarColor(seed);
  const positive = net >= 0;
  const zero = Math.round(Math.abs(net)) === 0;
  const balanceFg = zero ? colors.muted : positive ? colors.error : colors.success;
  const balanceLabel = zero ? "Settled" : positive ? "Will give" : "Advance";
  const rel = shortAgo(timeAgo(lastActivity));
  const amtText = `₹${Math.round(Math.abs(net)).toLocaleString("en-IN")}`;
  const narrow = useWindowDimensions().width < 340;
  const total = tripCount + invoiceCount;
  const showGst = !!gstin && !hideGstTag;
  const showPending = !!gstin && pendingGstCount > 0;

  const meta = [
    phone || "No phone",
    `${total} ${total === 1 ? "trip" : "trips"}`,
    rel,
  ].filter(Boolean);

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onMore}
      delayLongPress={350}
      style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceSecondary }]}
    >
      <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
        <Text style={[styles.avatarText, { color: avatar.fg }]}>{seed.charAt(0).toUpperCase()}</Text>
      </View>

      <View style={styles.middle}>
        <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15}>
          {name}
        </Text>
        <Text
          testID={testID ? `${testID}-phone` : undefined}
          style={[styles.meta, narrow && { fontSize: 11 }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
        >
          {meta.join("  ·  ")}
        </Text>
        {showGst || showPending ? (
          <View style={styles.badgeRow}>
            {showGst ? (
              <View style={styles.gstTag} testID={testID ? `${testID}-gst-tag` : undefined}>
                <Text style={styles.gstTagText} maxFontSizeMultiplier={1}>GST</Text>
              </View>
            ) : null}
            {showPending ? (
              <View style={styles.pendingPill} testID={testID ? `${testID}-gst-pending` : undefined}>
                <Ionicons name="alert-circle-outline" size={11} color={colors.warningStrong} />
                <Text style={styles.pendingText} maxFontSizeMultiplier={1.05}>
                  {pendingGstCount} GST Pending
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.right} testID={testID ? `${testID}-balance` : undefined}>
        <Text
          style={[styles.amount, { color: balanceFg }, narrow && { fontSize: 14 }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
        >
          {amtText}
        </Text>
        <Text style={[styles.amountLabel, { color: balanceFg }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
          {balanceLabel}
        </Text>
      </View>

      {phone ? (
        <Pressable
          testID={testID ? `${testID}-call` : undefined}
          onPress={(e) => {
            e.stopPropagation?.();
            Linking.openURL(`tel:${phone}`).catch(() => {});
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.callBtn, pressed && { opacity: 0.7 }]}
          accessibilityLabel={`Call ${name}`}
        >
          <Ionicons name="call-outline" size={16} color={colors.success} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 76,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 17, fontWeight: "800" },
  middle: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface, letterSpacing: -0.2 },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 5 },
  gstTag: {
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  gstTagText: { fontSize: 10, fontWeight: "800", color: colors.onBrandSecondary, letterSpacing: 0.4 },
  pendingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.warningBg,
  },
  pendingText: { fontSize: 10, fontWeight: "700", color: colors.warningStrong },
  right: { alignItems: "flex-end", flexShrink: 0, maxWidth: "38%" },
  amount: { fontSize: 15, fontWeight: "800", fontFamily: monoFont },
  amountLabel: { fontSize: 11, fontWeight: "600", marginTop: 2, opacity: 0.85 },
  callBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.successBg,
  },
});
