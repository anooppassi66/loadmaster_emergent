import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { AppText as Text } from "./AppText";
import { formatMonthYear } from "./dateFormat";
import { colors, radius } from "./theme";

/** Last `count` months as YYYY-MM keys, newest first. */
export function useLastMonths(count = 6) {
  return useMemo(() => {
    const now = new Date();
    return Array.from({ length: count }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      return {
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: formatMonthYear(d),
      };
    });
  }, [count]);
}

/** One shared month selector for every driver details section. */
export function MonthChips({
  value,
  onChange,
  testIDPrefix = "month",
}: {
  value: string;
  onChange: (key: string) => void;
  testIDPrefix?: string;
}) {
  const months = useLastMonths();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {months.map((m) => {
        const active = m.key === value;
        return (
          <Pressable
            key={m.key}
            testID={`${testIDPrefix}-${m.key}`}
            onPress={() => onChange(m.key)}
            style={[styles.chip, active && styles.chipActive]}
          >
            <Text style={[styles.text, active && styles.textActive]}>{m.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: 6, paddingBottom: 12, paddingRight: 24 },
  chip: {
    height: 36,
    paddingHorizontal: 12,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: colors.surfaceSecondary,
  },
  chipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
  text: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  textActive: { color: colors.onBrand },
});
