import React, { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { FAB_MENU_SPRING, animateFabLabel, useFabPress } from "./fabMotion";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

export type NotesFabItem = {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  testID: string;
  onPress: () => void;
};

/**
 * Home "Notes" FAB: full "Notes" pill at top, shrinks to a 48px circle
 * while scrolling down (`collapsed`). With 2+ items, tap opens a small
 * speed-dial above it; with 1 item, tap opens that item directly.
 */
export function NotesFab({ collapsed, items }: { collapsed: boolean; items: NotesFabItem[] }) {
  const [open, setOpen] = useState(false);
  const label = useRef(new Animated.Value(1)).current;
  const menu = useRef(new Animated.Value(0)).current;

  const press = useFabPress();
  useEffect(() => animateFabLabel(label, !(collapsed && !open)), [collapsed, open, label]);

  useEffect(() => {
    Animated.spring(menu, { toValue: open ? 1 : 0, ...FAB_MENU_SPRING, useNativeDriver: true }).start();
  }, [open, menu]);

  const tap = () => {
    if (items.length === 1) return items[0].onPress();
    setOpen((o) => !o);
  };
  const pick = (it: NotesFabItem) => {
    setOpen(false);
    it.onPress();
  };

  const rotate = menu.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] });
  return (
    <>
      {open ? (
        <Pressable testID="home-notes-backdrop" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: menu }]} />
        </Pressable>
      ) : null}
      <View style={styles.wrap} pointerEvents="box-none">
        {open
          ? items.map((it, i) => {
              // Bottom item appears first, the next one a beat later.
              const n = items.length - 1 - i;
              const start = Math.min(n * 0.25, 0.5);
              const t = menu.interpolate({ inputRange: [start, Math.min(start + 0.5, 1)], outputRange: [0, 1], extrapolate: "clamp" });
              return (
                <Animated.View
                  key={it.key}
                  style={{ opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}
                >
                  <Pressable
                    testID={it.testID}
                    onPress={() => pick(it)}
                    accessibilityLabel={it.label}
                    style={({ pressed }) => [styles.item, pressed && { opacity: 0.85 }]}
                  >
                    <View style={styles.itemIcon}>
                      <Ionicons name={it.icon} size={18} color={colors.brand} />
                    </View>
                    <Text style={styles.itemText}>{it.label}</Text>
                  </Pressable>
                </Animated.View>
              );
            })
          : null}
        <Animated.View style={{ transform: [{ scale: press.scale }] }}>
        <Pressable
          testID="home-notes-fab"
          onPress={tap}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          accessibilityLabel={open ? "Close notes" : "Notes"}
          style={({ pressed }) => [styles.fab, pressed && { opacity: 0.9 }]}
        >
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Ionicons name={open ? "close" : "journal-outline"} size={20} color={colors.onBrand} />
          </Animated.View>
          <Animated.View
            style={{
              overflow: "hidden",
              maxWidth: label.interpolate({ inputRange: [0, 1], outputRange: [0, 64] }),
              marginLeft: label.interpolate({ inputRange: [0, 1], outputRange: [0, 8] }),
              marginRight: label.interpolate({ inputRange: [0, 1], outputRange: [0, 6] }),
              opacity: label,
            }}
          >
            <Text style={styles.fabText} numberOfLines={1}>
              Notes
            </Text>
          </Animated.View>
        </Pressable>
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(0,0,0,0.35)" },
  wrap: { position: "absolute", right: spacing.lg, bottom: spacing.lg, alignItems: "flex-end", gap: spacing.sm },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    // Same size/shadow as PrimaryFab (48px navy pill) on every screen.
    height: 48,
    minWidth: 48,
    paddingLeft: 14,
    paddingRight: 14,
    borderRadius: 24,
    backgroundColor: colors.brand,
    elevation: 5,
    shadowColor: "#0F172A",
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  fabText: { color: colors.onBrand, fontWeight: "700", fontSize: 15, letterSpacing: 0.2 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 48,
    paddingLeft: 6,
    paddingRight: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  itemIcon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.brandTertiary },
  itemText: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
});
