import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText as Text } from "./AppText";
import { colors, spacing } from "./theme";

export type SegmentTab<K extends string> = { key: K; label: string; count?: number };

/** App standard PRIMARY tabs (switch the data set): white bar, 44px,
 *  navy text + 2px navy underline on the active tab. Filters use pill
 *  chips (32px) instead — never this component. */
export function SegmentTabs<K extends string>({
  tabs,
  value,
  onChange,
  testIDPrefix,
}: {
  tabs: SegmentTab<K>[];
  value: K;
  onChange: (k: K) => void;
  testIDPrefix?: string;
}) {
  return (
    <View style={s.bar} accessibilityRole="tablist">
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <Pressable
            key={t.key}
            testID={testIDPrefix ? `${testIDPrefix}-${t.key}` : undefined}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(t.key)}
            style={s.tab}
          >
            <Text style={[s.label, on && s.labelOn]} numberOfLines={1}>
              {t.label}
              {typeof t.count === "number" ? <Text style={[s.count, on && s.countOn]}>{`  ${t.count}`}</Text> : null}
            </Text>
            <View style={[s.underline, on && s.underlineOn]} />
          </Pressable>
        );
      })}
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
  tab: { flex: 1, height: 44, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "600", color: colors.onSurfaceSecondary },
  labelOn: { color: colors.brand, fontWeight: "800" },
  count: { fontSize: 13, fontWeight: "600", color: colors.muted },
  countOn: { color: colors.brand },
  underline: { position: "absolute", left: 12, right: 12, bottom: 0, height: 2, borderRadius: 1 },
  underlineOn: { backgroundColor: colors.brand },
});
