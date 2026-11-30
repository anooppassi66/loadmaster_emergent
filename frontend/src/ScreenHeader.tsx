import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React from "react";
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import { useDarkStatusBar } from "./useDarkStatusBar";

/** Main (bottom-tab) pages: white header, dark title, 1px divider. */
function DarkStatusBar() {
  useDarkStatusBar();
  return null;
}

export function ScreenHeader({
  title,
  titleBadge,
  subtitle,
  onTitlePress,
  right,
  testID,
  fallbackHref = "/(tabs)",
  noBack = false,
  variant = "detail",
  noDivider = false,
}: {
  title: string;
  /** Small badge shown right after the title (e.g. GST status). */
  titleBadge?: React.ReactNode;
  subtitle?: string;
  /** Makes the title block tappable (e.g. ledger name → Customer Profile). */
  onTitlePress?: () => void;
  right?: React.ReactNode;
  testID?: string;
  /** Where to go if there's no back stack (e.g. deep link / refresh). */
  fallbackHref?: string;
  /** Bottom-tab root screens: no back arrow (same as Trips/Customers). */
  noBack?: boolean;
  /** "main" = bottom-tab root page (white header); "detail" = navy. */
  variant?: "main" | "detail";
  /** Main pages with tabs right below: the tab bar draws the divider. */
  noDivider?: boolean;
}) {
  const main = variant === "main";
  const insets = useSafeAreaInsets();
  // Title: always 18px (main 22px), one line, ends with "…" if too long.
  const router = useRouter();
  const onBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(fallbackHref as any);
    }
  };
  return (
    <View
      style={[styles.wrap, main && styles.wrapMain, main && noDivider && { borderBottomWidth: 0 }, { paddingTop: insets.top + 6 }]}
      testID={testID}
    >
      {main ? <DarkStatusBar /> : null}
      <View style={styles.row}>
        {noBack ? null : (
          <Pressable
            testID="header-back-btn"
            onPress={onBack}
            style={({ pressed }) => [styles.back, main && styles.backMain, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="arrow-back" size={22} color={main ? colors.onSurface : "#FFFFFF"} />
          </Pressable>
        )}
        <Pressable
          testID="header-title"
          disabled={!onTitlePress}
          onPress={onTitlePress}
          style={({ pressed }) => [{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: "center" }, pressed && { opacity: 0.7 }]}
        >
          <View style={styles.titleRow}>
            <Text
              style={[styles.title, main && styles.titleMain, { flexShrink: 1 }]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {onTitlePress ? (
              <Ionicons name="chevron-forward" size={16} color={main ? colors.muted : "#FFFFFF"} style={{ marginLeft: 2 }} />
            ) : null}
            {titleBadge}
          </View>
          {subtitle ? (
            <Text style={[styles.subtitle, main && styles.subtitleMain]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </Pressable>
        {right ? <View style={{ marginLeft: spacing.sm, flexShrink: 0 }}>{right}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.brand,
    // Same rhythm as the Customers tab header: equal space above and below
    // the 44px content row, 16px side padding.
    paddingHorizontal: spacing.lg,
    // safe area + 56px: 6 + 44px content row + 6.
    paddingBottom: 6,
  },
  wrapMain: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backMain: { backgroundColor: colors.surfaceSecondary },
  titleMain: { color: colors.onSurface, fontWeight: "800", fontSize: 22 },
  subtitleMain: { color: colors.muted, fontSize: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 40, // = back button height, same as Customers header
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    marginRight: spacing.sm,
  },
  // Same type scale as the Customers tab header.
  // Detail pages: 18px title + 12px subtitle (main pages: 22px).
  title: { color: "#fff", fontSize: 18, fontWeight: "800", letterSpacing: -0.2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  subtitle: { color: "#CBD5E1", fontSize: 12, fontWeight: "500", marginTop: 2 },
});
