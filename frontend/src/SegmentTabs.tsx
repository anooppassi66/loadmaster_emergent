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
        <Text style={[s.label, on && s.labelOn]} numberOfLines={1}>
          {t.label}
          {typeof t.count === "number" ? (
            <Text testID={t.countTestID} style={[s.count, on && s.countOn]}>{`  ${t.count}`}</Text>
          ) : null}
        </Text>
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
  tab: { height: 44, alignItems: "center", justifyContent: "center" },
  tabFill: { flex: 1 },
  // No `flex: 0` here — RN-web maps it to flex-basis 0%, collapsing each
  // tab to just its padding (labels disappeared on E-Way Bills).
  tabScroll: { flexShrink: 0, paddingHorizontal: 14 },
  label: { fontSize: 14, fontWeight: "600", color: colors.onSurfaceSecondary },
  labelOn: { color: colors.brand, fontWeight: "800" },
  count: { fontSize: 13, fontWeight: "600", color: colors.muted },
  countOn: { color: colors.brand },
  underline: { position: "absolute", left: 12, right: 12, bottom: 0, height: 2, borderRadius: 1 },
  underlineOn: { backgroundColor: colors.brand },
});
