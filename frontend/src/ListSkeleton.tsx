/**
 * ListSkeleton — the app's single shared loading placeholder for list
 * pages. Shown ONLY while the first data fetch is in flight, so pages
 * never flash "No data" / empty states before the backend (or local
 * cache) has actually answered. Purely visual, driven entirely by the
 * caller's load state — no artificial delays.
 *
 * Usage:
 *   const [firstLoadDone, setFirstLoadDone] = useState(false);
 *   const load = useCallback(async () => { ...; setFirstLoadDone(true); }, []);
 *   ...
 *   {items.length === 0
 *     ? firstLoadDone ? <EmptyState/> : <ListSkeleton/>
 *     : <List …/>}
 */

import { useEffect, useRef } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { colors, radius, spacing } from "./theme";

export function Bone({ style }: { style?: object }) {
  const opacity = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 650,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[styles.bone, style, { opacity }]} />;
}

export function ListSkeleton({
  rows = 4,
  testID,
}: {
  rows?: number;
  testID?: string;
}) {
  return (
    <View style={styles.wrap} testID={testID ?? "list-skeleton"}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.row}>
            <Bone style={styles.avatar} />
            <View style={styles.midCol}>
              <Bone style={styles.title} />
              <Bone style={styles.subtitle} />
            </View>
            <Bone style={styles.pill} />
          </View>
          <Bone style={styles.footer} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  midCol: {
    flex: 1,
    gap: 8,
  },
  bone: {
    backgroundColor: colors.border,
    borderRadius: 6,
    height: 12,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  title: {
    width: "55%",
  },
  subtitle: {
    width: "80%",
    height: 10,
  },
  pill: {
    width: 56,
    height: 20,
    borderRadius: 10,
  },
  footer: {
    width: "40%",
    height: 10,
    marginTop: 10,
  },
});
