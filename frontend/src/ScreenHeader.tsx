import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import React from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";

export function ScreenHeader({
  title,
  titleBadge,
  subtitle,
  right,
  testID,
  fallbackHref = "/(tabs)",
}: {
  title: string;
  /** Small badge shown right after the title (e.g. GST status). */
  titleBadge?: React.ReactNode;
  subtitle?: string;
  right?: React.ReactNode;
  testID?: string;
  /** Where to go if there's no back stack (e.g. deep link / refresh). */
  fallbackHref?: string;
}) {
  const insets = useSafeAreaInsets();
  // Small phones (<360px): long titles drop to 15px and may wrap to 2 lines.
  const narrow = useWindowDimensions().width < 360;
  const router = useRouter();
  const onBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(fallbackHref as any);
    }
  };
  return (
    <View style={[styles.wrap, { paddingTop: insets.top }]} testID={testID}>
      <View style={styles.row}>
        <Pressable
          testID="header-back-btn"
          onPress={onBack}
          style={({ pressed }) => [styles.back, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.titleRow}>
            <Text
              style={[styles.title, { flexShrink: 1 }, narrow && title.length > 14 ? { fontSize: 15, lineHeight: 18 } : null]}
              numberOfLines={narrow && title.length > 14 ? 2 : 1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {title}
            </Text>
            {titleBadge}
          </View>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {right ? <View style={{ marginLeft: spacing.sm, flexShrink: 0 }}>{right}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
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
  title: { color: "#fff", fontSize: 18, fontWeight: "800" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  subtitle: { color: "#CBD5E1", fontSize: 12, marginTop: 2 },
});
