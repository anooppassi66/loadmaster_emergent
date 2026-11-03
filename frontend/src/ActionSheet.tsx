import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";

// Permanent fix (Oct 2026): this Modal uses navigationBarTranslucent, so
// it ALWAYS draws edge-to-edge and the system nav bar can cover the last
// row (the client's "Cancel button cut off" photo). The real bottom
// inset must therefore be padded unconditionally — in every shell
// (Expo Go, dev build, installed APK), gesture-nav or 3-button-nav.
// Worst case on a letterboxed shell is a slightly taller sheet, never a
// cut-off button.

export type SheetAction = {
  key: string;
  label: string;
  tone?: "default" | "danger" | "success" | "brand" | "primary";
  icon?: string;
  /** Ionicons glyph name — rendered at a uniform size before the label. */
  ionicon?: string;
  onPress: () => void;
  testID?: string;
};

export function ActionSheet({
  visible,
  onClose,
  title,
  subtitle,
  actions,
  testID,
  children,
  closeIcon,
  horizontal,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
  testID?: string;
  /** Optional content shown between the subtitle and the actions. */
  children?: React.ReactNode;
  /** Show a ✕ at the top-right instead of the bottom Cancel button. */
  closeIcon?: boolean;
  /** Lay the actions out side by side (equal width, compact). */
  horizontal?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} testID="sheet-backdrop" />
      <View
        testID={testID}
        style={[
          styles.sheet,
          {
            // Translucent-nav Modal draws under the Android nav bar, yet some
            // shells (non edge-to-edge main window) report insets.bottom = 0.
            // Reserve at least a 3-button nav bar height so Cancel is never covered.
            paddingBottom: insets.bottom + spacing.md,
          },
        ]}
      >
        <View style={styles.grabber} />
        {closeIcon ? (
          <Pressable
            onPress={onClose}
            hitSlop={8}
            style={({ pressed }) => [styles.closeX, pressed && { opacity: 0.7 }]}
            testID="sheet-close"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={20} color={colors.onSurface} />
          </Pressable>
        ) : null}
        {/* Scrolls when content is taller than the screen (small phones,
            large system font) — Cancel stays pinned below. */}
        <ScrollView
          style={{ maxHeight: Math.max(160, Math.min(winH * 0.75, winH - insets.top - insets.bottom - 160)) }}
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
        {title ? <Text style={[styles.title, closeIcon && { paddingHorizontal: 44 }]}>{title}</Text> : null}
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {children}
        <View style={[{ marginTop: spacing.md }, horizontal && styles.hRow]}>
          {actions.map((a) => {
            const palette = getTone(a.tone || "default");
            if (horizontal)
              return (
                <Pressable
                  key={a.key}
                  testID={a.testID}
                  onPress={() => {
                    onClose();
                    setTimeout(a.onPress, 60);
                  }}
                  style={({ pressed }) => [styles.hAction, { backgroundColor: palette.bg, borderColor: palette.border }, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                >
                  {a.ionicon ? <Ionicons name={a.ionicon as any} size={18} color={palette.fg} /> : null}
                  <Text style={[styles.hLabel, { color: palette.fg }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                    {a.label}
                  </Text>
                </Pressable>
              );
            return (
              <Pressable
                key={a.key}
                testID={a.testID}
                onPress={() => {
                  onClose();
                  // defer callback slightly so modal can unmount
                  setTimeout(a.onPress, 60);
                }}
                style={({ pressed }) => [
                  styles.action,
                  { backgroundColor: palette.bg, borderColor: palette.border },
                  pressed && { opacity: 0.85 },
                ]}
              >
                {a.ionicon ? (
                  <View style={styles.ionBox}>
                    <Ionicons name={a.ionicon as any} size={18} color={palette.fg} />
                  </View>
                ) : a.icon ? (
                  <Text style={[styles.actionIcon, { color: palette.fg }]}>
                    {a.icon}
                  </Text>
                ) : null}
                <Text style={[styles.actionLabel, { color: palette.fg }]}>
                  {a.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        </ScrollView>
        {closeIcon ? null : (
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.cancel, pressed && { opacity: 0.85 }]}
            testID="sheet-cancel"
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Ionicons name="close-circle-outline" size={20} color={colors.onSurfaceSecondary} />
            <Text style={styles.cancelText} numberOfLines={1}>Cancel</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

function getTone(tone: NonNullable<SheetAction["tone"]>) {
  switch (tone) {
    case "danger":
      return { bg: colors.errorBg, fg: colors.error, border: colors.errorBg };
    case "success":
      return { bg: colors.successBg, fg: colors.success, border: colors.successBg };
    case "brand":
      return { bg: colors.brandTertiary, fg: colors.brand, border: colors.brandSecondary };
    case "primary":
      return { bg: colors.brandPrimary, fg: colors.onSurfaceInverse, border: colors.brandPrimary };
    default:
      return { bg: colors.surfaceSecondary, fg: colors.onSurface, border: colors.border };
  }
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  closeX: {
    position: "absolute",
    top: spacing.sm,
    right: spacing.sm,
    zIndex: 2,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    marginBottom: spacing.sm,
  },
  actionIcon: { fontSize: 16, fontWeight: "800", width: 20, textAlign: "center" },
  actionLabel: { fontSize: 14, fontWeight: "500" },
  ionBox: { width: 24, alignItems: "center", justifyContent: "center" },
  hRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  hAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: 10,
  },
  hLabel: { fontSize: 14, fontWeight: "500", flexShrink: 1 },
  cancel: {
    marginTop: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  cancelText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 15 },
});
