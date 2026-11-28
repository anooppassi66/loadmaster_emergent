import Ionicons from "@react-native-vector-icons/ionicons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

type Props = {
  testID: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  /** One-line summary shown in the header (most useful while collapsed). */
  summary?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

/** Card with a tappable header that shows / hides its form fields. */
export function CollapsibleSection({ testID, icon, title, summary, open, onToggle, children }: Props) {
  return (
    <View style={[s.card, open && s.cardOpen]}>
      <Pressable
        testID={`${testID}-toggle`}
        onPress={onToggle}
        style={s.head}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={s.iconWrap}>
          <Ionicons name={icon} size={18} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>{title}</Text>
          {summary ? (
            <Text style={s.summary} numberOfLines={2} testID={`${testID}-summary`}>
              {summary}
            </Text>
          ) : null}
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? <View style={s.body}>{children}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  cardOpen: { paddingBottom: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56 },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  summary: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary, marginTop: 2 },
  body: {
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
