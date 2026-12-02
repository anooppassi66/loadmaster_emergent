import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ActionSheet } from "./ActionSheet";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

export type FilterOption = { key: string; label: string; on: boolean; onPress: () => void; testID?: string };
export type FilterGroup = { title: string; options: FilterOption[] };

/** Parties → one "Sort & Filter" sheet: titled groups of choice chips
 *  (applied live) + Reset / "Show N results" pinned at the bottom. */
export function PartyFilterSheet({
  visible,
  onClose,
  groups,
  resultCount,
  onReset,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  groups: FilterGroup[];
  resultCount: number;
  onReset: () => void;
  testID?: string;
}) {
  return (
    <ActionSheet
      testID={testID}
      visible={visible}
      onClose={onClose}
      title="Sort & Filter"
      closeIcon
      horizontal
      actions={[
        { key: "reset", label: "Reset", testID: "filter-reset-all", onPress: onReset },
        {
          key: "show",
          label: `Show ${resultCount} result${resultCount === 1 ? "" : "s"}`,
          tone: "primary",
          testID: "filter-show-results",
          onPress: () => {},
        },
      ]}
    >
      {groups.map((g) => (
        <View key={g.title} style={styles.group}>
          <Text style={styles.groupTitle}>{g.title}</Text>
          <View style={styles.chips}>
            {g.options.map((o) => (
              <Pressable
                key={o.key}
                testID={o.testID}
                onPress={o.onPress}
                accessibilityRole="button"
                accessibilityState={{ selected: o.on }}
                style={({ pressed }) => [styles.chip, o.on && styles.chipOn, pressed && { opacity: 0.85 }]}
              >
                {o.on ? <Ionicons name="checkmark" size={14} color={colors.brand} /> : null}
                <Text style={[styles.chipText, o.on && styles.chipTextOn]} numberOfLines={1}>
                  {o.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ActionSheet>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: spacing.lg },
  groupTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: colors.muted,
    textTransform: "uppercase",
    marginBottom: spacing.sm,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  chipOn: { borderColor: colors.brand, backgroundColor: colors.brandTertiary },
  chipText: { fontSize: 14, fontWeight: "500", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.brand, fontWeight: "700" },
  appliedRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: spacing.sm },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    paddingLeft: 10,
    paddingRight: 6,
    minHeight: 28,
    borderRadius: 999,
    maxWidth: 260,
  },
  appliedChipText: { color: colors.brand, fontSize: 12.5, fontWeight: "600" },
  resetBtn: { paddingHorizontal: 8, minHeight: 28, justifyContent: "center" },
  resetText: { fontSize: 12.5, fontWeight: "700", color: colors.error },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnOn: { borderColor: colors.brand, backgroundColor: colors.brandTertiary },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.brand,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: colors.onBrand, fontSize: 10, fontWeight: "800" },
  dot: { position: "absolute", top: 7, right: 7, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.warningStrong },
});

/** The single Sort & Filter button beside the search bar. Shows a count
 *  badge when anything is applied, else an optional attention dot. */
export function FilterButton({
  active,
  onPress,
  dot,
  testID,
}: {
  active: number;
  onPress: () => void;
  dot?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel="Sort and filter"
      style={({ pressed }) => [styles.iconBtn, active > 0 && styles.iconBtnOn, pressed && { opacity: 0.85 }]}
    >
      <Ionicons name="options-outline" size={19} color={active > 0 ? colors.brand : colors.onSurfaceSecondary} />
      {active > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{active}</Text>
        </View>
      ) : dot ? (
        <View style={styles.dot} testID={testID ? `${testID}-dot` : undefined} />
      ) : null}
    </Pressable>
  );
}

/** Row of removable chips for whatever is applied — hidden when empty. */
export function AppliedChips({
  chips,
  onReset,
}: {
  chips: { key: string; label: string; onClear: () => void; testID?: string }[];
  onReset: () => void;
}) {
  if (!chips.length) return null;
  return (
    <View style={styles.appliedRow}>
      {chips.map((c) => (
        <View key={c.key} style={styles.appliedChip}>
          <Text style={styles.appliedChipText} numberOfLines={1}>{c.label}</Text>
          <Pressable testID={c.testID} onPress={c.onClear} hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }} accessibilityLabel={`Remove ${c.label}`}>
            <Ionicons name="close" size={14} color={colors.brand} />
          </Pressable>
        </View>
      ))}
      {chips.length > 1 ? (
        <Pressable testID="applied-reset-all" onPress={onReset} style={styles.resetBtn}>
          <Text style={styles.resetText}>Clear all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
