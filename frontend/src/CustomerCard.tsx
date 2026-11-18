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
  hideGstTag,
}: {
  name: string;
  phone?: string;
  /** Customer GST number — shows a GST tag beside the phone number. */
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
  /** Hide the GST tag (list is already a GST-only tab). */
  hideGstTag?: boolean;
}) {
  const seed = name || "?";
  const avatar = pickAvatarColor(seed);
  const positive = net >= 0;
  const balanceBg = positive ? "#FEE2E2" : "#DCFCE7";
  const balanceFg = positive ? "#DC2626" : "#16A34A";
  const balanceLabel = positive ? "WILL GIVE" : "ADVANCE";
  const rel = timeAgo(lastActivity);
  // Amount font steps down with length so big balances never get cut.
  const amtText = formatCurrency(Math.abs(net));
  const narrow = useWindowDimensions().width < 340;
  const amtFont =
    (amtText.length <= 9 ? 14 : amtText.length <= 11 ? 13 : amtText.length <= 13 ? 12 : 11) - (narrow ? 1 : 0);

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
          {/* Single line — ellipsis at the end only when space runs out. */}
          <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15}>
            {name}
          </Text>
          {/* Phone + GST tag share one line (reference design). */}
          <View style={styles.phoneRow}>
            {phone ? (
              <Text
                testID={testID ? `${testID}-phone` : undefined}
                style={[styles.phone, narrow && { fontSize: 12 }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.05}
              >
                {phone}
              </Text>
            ) : (
              <Text style={styles.phoneMuted} numberOfLines={1} maxFontSizeMultiplier={1.15}>No phone on file</Text>
            )}
            {gstin && !hideGstTag ? (
              <View
                style={[styles.gstTag, narrow && { paddingHorizontal: 5 }]}
                testID={testID ? `${testID}-gst-tag` : undefined}
              >
                <Text style={styles.gstTagText} maxFontSizeMultiplier={1}>GST</Text>
              </View>
            ) : null}
          </View>
          {/* GST Pending badge — own line, right below the phone number. */}
          {gstin && pendingGstCount > 0 ? (
            <View
              style={styles.gstPendingPill}
              testID={testID ? `${testID}-gst-pending` : undefined}
            >
              <Ionicons name="alert-circle" size={11} color="#B45309" />
              <Text style={styles.gstPendingText} maxFontSizeMultiplier={1.1}>
                {pendingGstCount} GST Pending
              </Text>
            </View>
          ) : null}
          {rel ? (
            <Text style={styles.updatedText} numberOfLines={1} maxFontSizeMultiplier={1.15}>
              {rel}
            </Text>
          ) : null}
        </View>

        {/* Right actions: Call + 3-dot menu with even spacing */}
        <View style={[styles.actions, narrow && { gap: 6 }]}>
        {phone ? (
          <Pressable
            testID={testID ? `${testID}-call` : undefined}
            onPress={(e) => {
              e.stopPropagation?.();
              Linking.openURL(`tel:${phone}`).catch(() => {});
            }}
            hitSlop={4}
            style={styles.callWrap}
          >
            <View style={styles.callBtn}>
              <Ionicons name="call" size={17} color="#16A34A" />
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
            hitSlop={4}
            style={styles.moreBtn}
          >
            <Ionicons name="ellipsis-vertical" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.bottom}>
        <View style={styles.tripPill}>
          <MaterialCommunityIcons name="truck" size={15} color={colors.brand} />
          <Text style={styles.tripPillText} numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {(() => {
              // 1 invoice item = 1 trip in the count.
              const total = tripCount + invoiceCount;
              return `${total} ${total === 1 ? "trip" : "trips"}`;
            })()}
          </Text>
        </View>
        <View
          style={[styles.balancePill, { backgroundColor: balanceBg }, narrow && { paddingHorizontal: 10, gap: 6 }]}
          testID={testID ? `${testID}-balance` : undefined}
        >
          <Text style={[styles.balanceLabel, { color: balanceFg }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {balanceLabel}
          </Text>
          <View
            style={[
              styles.balanceDivider,
              { backgroundColor: `${balanceFg}55` },
            ]}
          />
          <Text
            style={[styles.balanceValue, { color: balanceFg, fontSize: amtFont }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.15}
          >
            {amtText}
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
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
    marginBottom: spacing.md,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 22,
    fontWeight: "800",
  },
  name: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 3,
  },
  gstTag: {
    flexShrink: 0,
    backgroundColor: "#DBEAFE",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  gstTagText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#1E40AF",
    letterSpacing: 0.5,
  },
  // Phone never shrinks — the GST tag sits right beside it; the name
  // column above ellipsizes instead.
  phone: {
    fontSize: 13,
    color: colors.brandPrimary,
    fontWeight: "700",
    flexShrink: 0,
  },
  phoneMuted: { fontSize: 12, color: colors.muted, flexShrink: 1 },
  updatedText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "500",
    marginTop: 3,
  },
  callWrap: { alignItems: "center" },
  actions: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 0 },
  callBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DCFCE7",
  },
  moreBtn: {
    width: 32,
    height: 38,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: 12,
  },
  bottom: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  tripPill: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  tripPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.brand,
  },
  gstPendingPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 3,
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#F59E0B",
  },
  gstPendingText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#B45309",
    letterSpacing: 0.2,
  },
  // Reference layout: label left · divider centred · amount right.
  balancePill: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    height: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    gap: spacing.sm,
  },
  balanceLabel: {
    flexGrow: 1,
    flexShrink: 0,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  balanceDivider: {
    width: 1.5,
    height: 18,
  },
  balanceValue: {
    flexGrow: 1,
    flexShrink: 0,
    minWidth: 0,
    textAlign: "right",
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
  },
});
