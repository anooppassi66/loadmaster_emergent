import React from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  Image,
} from "react-native";
import { AppText as Text } from "./AppText";
import { colors, listCard, monoFont, radius } from "./theme";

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

/** "GRR Construction Pvt Ltd" → "GC" (company suffixes skipped). */
export function initials(name: string) {
  const w = name.trim().split(/\s+/).filter((x) => x && !/^(pvt|private|ltd|limited|llp|co|&|and)\.?$/i.test(x));
  return ((w[0]?.[0] || "") + (w.length > 1 ? w[1][0] : "")).toUpperCase() || "?";
}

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

/** Khatabook-style relative time: "Just now" · "45 minutes ago" ·
 *  "1 hour ago" · "3 hours ago" · "Yesterday" · "3 days ago" · "27 Nov 2026". */
export function relativeTime(iso: string): string {
  // Date-only values ("2026-10-26") have no time → parse as local midnight.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const d = dateOnly ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) {
    if (dateOnly) return "Today";
    const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  }
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function CustomerCard({
  name,
  phone,
  gstin,
  pendingGstCount = 0,
  net,
  onPress,
  onMore,
  testID,
  hideGstTag,
  lastSeen,
  photo,
}: {
  name: string;
  phone?: string;
  /** Customer GST number — shows a GST tag beside the name. */
  gstin?: string;
  /** Trips waiting to be converted to a GST invoice (GST customers only). */
  pendingGstCount?: number;
  net: number; // positive => will give (customer owes us), negative => advance
  onPress: () => void;
  /** Opened by long-press on the card. */
  onMore?: () => void;
  testID?: string;
  /** Hide the GST tag (list is already a GST-only tab). */
  hideGstTag?: boolean;
  /** ISO date of the last trip / payment / invoice (Khatabook "last seen"). */
  lastSeen?: string;
  /** Profile photo (data URI) — replaces the initial when set. */
  photo?: string;
}) {
  const seed = name || "?";
  const avatar = pickAvatarColor(seed);
  const positive = net >= 0;
  const zero = Math.round(Math.abs(net)) === 0;
  const balanceFg = zero ? colors.muted : positive ? colors.error : colors.success;
  const balanceLabel = zero ? "Settled" : positive ? "Will give" : "Advance";
  const amtText = `₹${Math.round(Math.abs(net)).toLocaleString("en-IN")}`;
  const narrow = useWindowDimensions().width < 340;
  const showPending = !!gstin && pendingGstCount > 0;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onMore}
      delayLongPress={350}
      style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceSecondary }]}
    >
      {photo ? (
        <Image source={{ uri: photo }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
          <Text style={[styles.avatarText, { color: avatar.fg }]}>{initials(seed)}</Text>
        </View>
      )}

      <View style={styles.middle}>
        <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15}>
          {name}
        </Text>
        <View style={styles.metaRow}>
          <Text
            testID={testID ? `${testID}-phone` : undefined}
            style={[styles.meta, narrow && { fontSize: 12 }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
          >
            {phone || "No phone"}
          </Text>
          {!hideGstTag ? (
            <View
              style={[styles.gstTag, !gstin && styles.nonGstTag]}
              testID={testID ? `${testID}-${gstin ? "gst" : "nongst"}-tag` : undefined}
            >
              <Text style={[styles.gstTagText, !gstin && styles.nonGstTagText]} maxFontSizeMultiplier={1}>
                {gstin ? "GST" : "Non-GST"}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          style={styles.lastSeen}
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
          testID={testID ? `${testID}-last-seen` : undefined}
        >
          {(lastSeen && relativeTime(lastSeen)) || "No transactions yet"}
        </Text>
        {showPending ? (
          <View style={styles.pendingPill} testID={testID ? `${testID}-gst-pending` : undefined}>
            <Text style={styles.pendingText} maxFontSizeMultiplier={1.05}>
              {pendingGstCount} GST Pending
            </Text>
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

    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    ...listCard,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 15, fontWeight: "800" },
  middle: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface, letterSpacing: -0.2 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6, rowGap: 4, marginTop: 3 },
  meta: { fontSize: 13, color: colors.muted },
  lastSeen: { fontSize: 12, color: colors.muted, marginTop: 3 },
  gstTag: {
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  gstTagText: { fontSize: 11, fontWeight: "800", color: colors.onBrandSecondary, letterSpacing: 0.4 },
  nonGstTag: { backgroundColor: colors.surfaceTertiary },
  nonGstTagText: { color: colors.onSurfaceTertiary },
  pendingPill: {
    alignSelf: "flex-start",
    marginTop: 5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.warningBg,
  },
  pendingText: { fontSize: 11, fontWeight: "700", color: colors.warningStrong },
  right: { alignItems: "flex-end", flexShrink: 0, maxWidth: "38%" },
  amount: { fontSize: 15, fontWeight: "800", fontFamily: monoFont },
  amountLabel: { fontSize: 12, fontWeight: "600", marginTop: 2, opacity: 0.85 },
});
