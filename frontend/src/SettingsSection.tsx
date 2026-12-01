import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

/** One compact row inside a grouped settings card. Tap to expand its
 *  content in place (accordion) — or, with `onPress`, to open something
 *  else (sheet / screen) instead. */
export function SettingsSection({
  icon,
  leading,
  title,
  summary,
  open,
  onToggle,
  onPress,
  first,
  testID,
  children,
}: {
  icon: string;
  leading?: ReactNode;
  title: string;
  summary?: ReactNode;
  open?: boolean;
  onToggle?: () => void;
  onPress?: () => void;
  first?: boolean;
  testID?: string;
  children?: ReactNode;
}) {
  return (
    <View style={[!first && styles.divider]}>
      <Pressable
        testID={testID}
        onPress={onPress || onToggle}
        accessibilityRole="button"
        accessibilityState={onPress ? undefined : { expanded: !!open }}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.8 }]}
      >
        {leading || (
          <View style={styles.iconWrap}>
            <Ionicons name={icon as any} size={18} color={colors.brandPrimary} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>{title}</Text>
          {summary ? (
            <Text style={styles.summary} numberOfLines={1}>
              {summary}
            </Text>
          ) : null}
        </View>
        <Ionicons
          name={onPress ? "chevron-forward" : open ? "chevron-up" : "chevron-down"}
          size={18}
          color={colors.muted}
        />
      </Pressable>
      {open && children ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: 10,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 14.5, fontWeight: "700", color: colors.onSurface },
  summary: { marginTop: 2, fontSize: 12, color: colors.muted, fontWeight: "500" },
  body: { paddingBottom: spacing.md },
});
