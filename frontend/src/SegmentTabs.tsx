import React from "react";
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

export type SegmentTab<K extends string> = {
  key: K;
  label: string;
  count?: number;
  /** Optional testID on the count text (e.g. "trips-count-all"). */
  countTestID?: string;
};

/** App standard PRIMARY tabs (switch the data set): white bar, 44px,
 *  14px label, navy 800 + 2px navy underline on the active tab.
 *  Filters use FilterChip pills (36px) instead — never this component.
 *  `scrollable` → tabs size to their label and the bar scrolls (5+ tabs). */
export function SegmentTabs<K extends string>({
  tabs,
  value,
  onChange,
  testIDPrefix,
  scrollable,
  style,
}: {
  tabs: SegmentTab<K>[];
  value: K;
  onChange: (k: K) => void;
  testIDPrefix?: string;
  scrollable?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const items = tabs.map((t) => {
    const on = t.key === value;
    return (
      <Pressable
        key={t.key}
        testID={testIDPrefix ? `${testIDPrefix}-${t.key}` : undefined}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        aria-selected={on}
        onPress={() => onChange(t.key)}
        style={[s.tab, scrollable ? s.tabScroll : s.tabFill]}
      >
        <Text style={[s.label, on && s.labelOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
          {t.label}
        </Text>
        {typeof t.count === "number" ? (
          <View style={[s.badge, on && s.badgeOn]}>
            <Text testID={t.countTestID} style={[s.badgeText, on && s.badgeTextOn]}>
              {t.count > 99 ? "99+" : t.count}
            </Text>
          </View>
        ) : null}
        <View style={[s.underline, on && s.underlineOn]} />
      </Pressable>
    );
  });
  if (scrollable) {
    return (
      <View style={[s.bar, s.barScroll, style]} accessibilityRole="tablist">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.sm }}>
          {items}
        </ScrollView>
      </View>
    );
  }
  return (
    <View style={[s.bar, style]} accessibilityRole="tablist">
      {items}
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  barScroll: { paddingHorizontal: 0 },
  tab: { height: 44, flexDirection: "row", gap: 6, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  tabFill: { flex: 1 },
  // No `flex: 0` here — RN-web maps it to flex-basis 0%, collapsing each
  // tab to just its padding (labels disappeared on E-Way Bills).
  tabScroll: { flexShrink: 0, paddingHorizontal: 14 },
  label: { flexShrink: 1, fontSize: 14, fontWeight: "600", color: colors.onSurfaceSecondary },
  labelOn: { color: colors.brand, fontWeight: "800" },
  // Same count badge as the Customers All / GST / Non-GST chips.
  badge: {
    minWidth: 20,
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.border,
  },
  badgeOn: { backgroundColor: colors.brand },
  badgeText: { fontSize: 11, fontWeight: "600", color: colors.onSurfaceSecondary },
  badgeTextOn: { color: colors.onBrand },
  underline: { position: "absolute", left: 12, right: 12, bottom: 0, height: 2, borderRadius: 1 },
  underlineOn: { backgroundColor: colors.brand },
});
