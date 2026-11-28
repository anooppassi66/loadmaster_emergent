import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

/** Uppercase section title + white card — shared by the Vehicles,
 *  Materials and New Customer forms (same look as Create Invoice). */
export function FormSection({
  title,
  right,
  children,
  style,
  flush,
  testID,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** No inner padding — for list cards with full-width dividers. */
  flush?: boolean;
  testID?: string;
}) {
  return (
    <View style={s.wrap} testID={testID}>
      <View style={s.head}>
        <Text style={s.title}>{title}</Text>
        {right}
      </View>
      <View style={[s.card, flush && s.flush, style]}>{children}</View>
    </View>
  );
}

export const formSectionStyles = StyleSheet.create({
  /** One row inside a flush list card. */
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 64,
    paddingVertical: 12,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  iconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  delBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});

const s = StyleSheet.create({
  wrap: { marginBottom: 20 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm, minHeight: 20 },
  title: { fontSize: 11, fontWeight: "800", letterSpacing: 0.8, color: colors.muted, textTransform: "uppercase" },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    paddingBottom: spacing.xs,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  flush: { padding: 0, paddingBottom: 0, overflow: "hidden" },
});
