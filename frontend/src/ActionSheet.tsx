import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, { SlideInDown, SlideOutDown } from "react-native-reanimated";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import { emojiToIonicon } from "./emojiIcon";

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
  /** Horizontal mode: take the whole first row (primary action). */
  fullWidth?: boolean;
  /** Short grey line under the label explaining the action. */
  hint?: string;
  /** Group heading — shown above the first row of each new section. */
  section?: string;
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
  avoidKeyboard,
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
  /** Lift the sheet above the keyboard (sheets with inputs). */
  avoidKeyboard?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  return (
    <Modal
        avoidKeyboard={avoidKeyboard}
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} testID="sheet-backdrop" />
      {/* Backdrop fades (Modal), the sheet itself slides up — app standard. */}
      <Animated.View
        entering={SlideInDown.duration(250)}
        exiting={SlideOutDown.duration(200)}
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
        <View style={{ marginTop: spacing.md }}>
          {horizontal || !actions.length ? null : (
            <View style={styles.listCard}>
              {actions.map((a, i) => {
                const row = getRowTone(a.tone || "default");
                return (
                  <View key={a.key}>
                    {a.section && (i === 0 || actions[i - 1].section !== a.section) ? (
                      <Text style={[styles.sectionLabel, i > 0 && styles.sectionGap]}>{a.section}</Text>
                    ) : i > 0 ? (
                      <View style={styles.divider} />
                    ) : null}
                    <Pressable
                      testID={a.testID}
                      onPress={() => {
                        onClose();
                        // defer callback slightly so modal can unmount
                        setTimeout(a.onPress, 60);
                      }}
                      style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: colors.surfaceSecondary }]}
                      accessibilityRole="button"
                    >
                      <View style={[styles.iconCircle, { backgroundColor: row.iconBg }]}>
                        {a.ionicon ? (
                          <Ionicons name={a.ionicon as any} size={18} color={row.fg} />
                        ) : a.icon ? (
                          <Ionicons name={emojiToIonicon(a.icon) as any} size={18} color={row.fg} />
                        ) : (
                          <Ionicons name="ellipse-outline" size={14} color={row.fg} />
                        )}
                      </View>
                      <View style={styles.rowText}>
                        <Text style={[styles.actionLabel, { color: row.label }]} numberOfLines={1}>
                          {a.label}
                        </Text>
                        {a.hint ? (
                          <Text style={styles.rowHint} numberOfLines={1}>
                            {a.hint}
                          </Text>
                        ) : null}
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
        </View>
        </ScrollView>
        {/* Horizontal actions pinned under the scroll — always visible. */}
        {horizontal ? (
        <View style={[styles.hRow, styles.hSticky]}>
          {actions.map((a) => {
            const tone = getTone(a.tone || "default");
            // Primary = filled; every other action = white outline
            // (danger keeps a red border + text).
            const palette =
              a.tone === "primary"
                ? tone
                : {
                    ...tone,
                    bg: colors.surface,
                    border:
                      a.tone === "danger"
                        ? colors.error
                        : a.tone === "brand"
                          ? colors.brand
                          : colors.inputBorder,
                  };
            return (
                <Pressable
                  key={a.key}
                  testID={a.testID}
                  onPress={() => {
                    onClose();
                    setTimeout(a.onPress, 60);
                  }}
                  style={({ pressed }) => [styles.hAction, a.fullWidth && styles.hActionFull, { backgroundColor: palette.bg, borderColor: palette.border }, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                >
                  {a.ionicon ? <Ionicons name={a.ionicon as any} size={18} color={palette.fg} /> : null}
                  <Text style={[styles.hLabel, { color: palette.fg }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                    {a.label}
                  </Text>
                </Pressable>
              );
          })}
        </View>
        ) : null}
        {closeIcon ? null : (
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.cancel, pressed && { opacity: 0.85 }]}
            testID="sheet-cancel"
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text style={styles.cancelText} numberOfLines={1}>Cancel</Text>
          </Pressable>
        )}
      </Animated.View>
    </Modal>
  );
}

// Clean tap-list palette: neutral row, tinted icon circle; only danger /
// success change the label colour so destructive rows stand out.
function getRowTone(tone: NonNullable<SheetAction["tone"]>) {
  switch (tone) {
    case "danger":
      return { iconBg: colors.errorBg, fg: colors.error, label: colors.error };
    case "success":
      return { iconBg: colors.successBg, fg: colors.success, label: colors.onSurface };
    default:
      return { iconBg: colors.brandTertiary, fg: colors.brand, label: colors.onSurface };
  }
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
    fontSize: 17,
    lineHeight: 22,
    paddingTop: 2,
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
  listCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 52,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 64 },
  sectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: colors.muted,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: 2,
    textTransform: "uppercase",
  },
  sectionGap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    marginTop: spacing.xs,
  },
  iconCircle: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, minWidth: 0 },
  rowHint: { fontSize: 12, color: colors.muted, marginTop: 1 },
  actionIcon: { fontSize: 16, fontWeight: "800", width: 20, textAlign: "center" },
  actionLabel: { fontSize: 15, fontWeight: "600" },
  hRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  hActionFull: { flexBasis: "100%" },
  hSticky: { marginTop: spacing.md, marginBottom: spacing.xs, flexWrap: "nowrap" },
  hAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderRadius: 12,
  },
  hLabel: { fontSize: 14, fontWeight: "600", flexShrink: 1 },
  cancel: {
    marginTop: spacing.xs,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
  },
  cancelText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 15 },
});
