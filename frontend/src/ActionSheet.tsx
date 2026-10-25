import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
  tone?: "default" | "danger" | "success" | "brand";
  icon?: string;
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
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
  testID?: string;
  /** Optional content shown between the subtitle and the actions. */
  children?: React.ReactNode;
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
            paddingBottom: insets.bottom + spacing.md,
          },
        ]}
      >
        <View style={styles.grabber} />
        {/* Scrolls when content is taller than the screen (small phones,
            large system font) — Cancel stays pinned below. */}
        <ScrollView style={{ maxHeight: winH * 0.75 }} bounces={false}>
        {title ? <Text style={styles.title}>{title}</Text> : null}
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {children}
        <View style={{ marginTop: spacing.md }}>
          {actions.map((a) => {
            const palette = getTone(a.tone || "default");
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
                {a.icon ? (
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
        <Pressable
          onPress={onClose}
          style={styles.cancel}
          testID="sheet-cancel"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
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
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  actionIcon: { fontSize: 18, fontWeight: "800", width: 20, textAlign: "center" },
  actionLabel: { fontSize: 15, fontWeight: "700" },
  cancel: {
    marginTop: spacing.xs,
    paddingVertical: 14,
    alignItems: "center",
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
  },
  cancelText: { color: colors.onSurfaceSecondary, fontWeight: "700" },
});
