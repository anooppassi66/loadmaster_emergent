import React, { useRef } from "react";
import Ionicons from "@react-native-vector-icons/ionicons";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import {
  Linking,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  Image,
} from "react-native";
import { AppText as Text } from "./AppText";
import { colors, monoFont, radius, softCard } from "./theme";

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
  variant = "customer",
  swipeActions,
}: {
  /** Swipe left → Call + WhatsApp reminder (only when a phone exists). */
  swipeActions?: boolean;
  /** Supplier cards say "To Pay" (amber) instead of "To Collect" (red). */
  variant?: "customer" | "supplier";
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
  const sup = variant === "supplier";
  const balanceFg = zero ? colors.muted : positive ? (sup ? colors.warningStrong : colors.error) : colors.success;
  const balanceLabel = zero ? "Settled" : positive ? (sup ? "To Pay" : "To Collect") : "Advance";
  const seen = lastSeen ? relativeTime(lastSeen) : "";
  const metaText = [phone, seen].filter(Boolean).join(" · ") || "No transactions yet";
  const amtText = `₹${Math.round(Math.abs(net)).toLocaleString("en-IN")}`;
  const narrow = useWindowDimensions().width < 340;
  const showPending = !!gstin && pendingGstCount > 0;
  const swipeRef = useRef<SwipeableMethods>(null);
  const digits = (phone || "").replace(/\D/g, "");
  const canSwipe = !!swipeActions && digits.length >= 10;
  const isOpen = useRef(false);
  // A customer who owes us gets the payment-reminder message.
  const remind = !zero && positive && !sup;

  const card = (
    <Pressable
      testID={testID}
      onPress={() => {
        // Tapping an open (swiped) card just closes it.
        if (isOpen.current) swipeRef.current?.close();
        else onPress();
      }}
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
        <View style={styles.nameRow}>
          <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1} ellipsizeMode="tail" maxFontSizeMultiplier={1.15}>
            {name}
          </Text>
          {/* Exception-only tag: GST customers get "GST"; Non-GST is the
              default and carries no tag. */}
          {!hideGstTag && !sup && gstin ? (
            <View style={styles.gstTag} testID={testID ? `${testID}-gst-tag` : undefined}>
              <Text style={styles.gstTagText} maxFontSizeMultiplier={1}>GST</Text>
            </View>
          ) : null}
        </View>
        {/* One meta line: phone · last activity. */}
        <Text
          style={[styles.meta, narrow && { fontSize: 12 }]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.1}
          testID={testID ? `${testID}-last-seen` : undefined}
        >
          {metaText}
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
        {/* Settled → just a quiet "Settled" (no ₹0). */}
        {zero ? null : (
          <Text
            style={[styles.amount, { color: balanceFg }, narrow && { fontSize: 14 }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.1}
          >
            {amtText}
          </Text>
        )}
        <Text style={[styles.amountLabel, { color: balanceFg }, zero && styles.settledLabel]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.1}>
          {balanceLabel}
        </Text>
      </View>

    </Pressable>
  );

  if (!canSwipe) return <View style={styles.gap}>{card}</View>;

  const act = (fn: () => void) => () => {
    swipeRef.current?.close();
    fn();
  };
  const call = () => Linking.openURL(`tel:${digits}`).catch(() => {});
  const whatsapp = () => {
    const local = digits.replace(/^0+/, "");
    const to = local.length === 10 ? `91${local}` : local;
    const msg = remind
        ? `Hi ${name}, this is a gentle reminder that ${amtText} is pending. Kindly clear the payment at your earliest convenience. Thank you.`
        : `Hi ${name},`;
    Linking.openURL(`https://wa.me/${to}?text=${encodeURIComponent(msg)}`).catch(() => {});
  };

  return (
    <View style={styles.gap}>
      <ReanimatedSwipeable
        ref={swipeRef}
        friction={2}
        rightThreshold={40}
        overshootRight={false}
        // Keep the soft card shadow visible (default container clips it).
        containerStyle={{ overflow: "visible" }}
        onSwipeableWillOpen={() => (isOpen.current = true)}
        onSwipeableWillClose={() => (isOpen.current = false)}
        renderRightActions={() => (
          <View style={styles.actions}>
            <Pressable
              testID={testID ? `${testID}-swipe-call` : undefined}
              onPress={act(call)}
              accessibilityRole="button"
              accessibilityLabel={`Call ${name}`}
              style={({ pressed }) => [styles.actBtn, { backgroundColor: colors.brand }, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="call" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>Call</Text>
            </Pressable>
            <Pressable
              testID={testID ? `${testID}-swipe-whatsapp` : undefined}
              onPress={act(whatsapp)}
              accessibilityRole="button"
              accessibilityLabel={`WhatsApp reminder to ${name}`}
              style={({ pressed }) => [styles.actBtn, { backgroundColor: "#128C7E" }, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="logo-whatsapp" size={20} color="#FFFFFF" />
              <Text style={styles.actText}>{remind ? "Remind" : "WhatsApp"}</Text>
            </Pressable>
          </View>
        )}
      >
        {card}
      </ReanimatedSwipeable>
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { marginBottom: 10 },
  // Brand colours (navy / WhatsApp green) — fixed in both themes.
  actions: { flexDirection: "row", gap: 8, paddingLeft: 8 },
  actBtn: { width: 72, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 4 },
  actText: { fontSize: 12, fontWeight: "800", color: "#FFFFFF" },
  // Home soft-card style: white, 16 radius, no border, very soft shadow.
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    ...softCard,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 68,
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
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  meta: { fontSize: 12.5, color: colors.muted, marginTop: 3 },
  gstTag: {
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  gstTagText: { fontSize: 11, fontWeight: "800", color: colors.onBrandSecondary, letterSpacing: 0.4 },
  pendingPill: {
    alignSelf: "flex-start",
    marginTop: 5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.warningBg,
  },
  pendingText: { fontSize: 11, fontWeight: "700", color: colors.warningStrong },
  right: { alignItems: "flex-end", flexShrink: 0, maxWidth: "34%" },
  amount: { fontSize: 16, fontWeight: "800", fontFamily: monoFont },
  settledLabel: { fontSize: 13, marginTop: 0, opacity: 1 },
  amountLabel: { fontSize: 11.5, fontWeight: "600", marginTop: 2, opacity: 0.75 },
});
