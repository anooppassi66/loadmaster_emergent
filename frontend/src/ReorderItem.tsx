import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors } from "./theme";

/**
 * One draggable row of a vertical list. Hold the ⠿ handle (long-press) and
 * drag up/down; on release the row moves to where it was dropped. Only the
 * handle starts a drag, so normal page scrolling is never hijacked.
 * `heights` holds the measured height of every row (by index).
 */
export function ReorderItem({
  index,
  count,
  heights,
  onMove,
  handleTestID,
  children,
}: {
  index: number;
  count: number;
  heights: { current: number[] };
  onMove: (from: number, to: number) => void;
  handleTestID: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const ty = useSharedValue(0);
  const active = useSharedValue(0);

  const drop = (dy: number) => {
    let to = index;
    let acc = 0;
    if (dy > 0) {
      for (let i = index + 1; i < count; i++) {
        const h = heights.current[i] || 120;
        if (dy > acc + h / 2) {
          acc += h;
          to = i;
        } else break;
      }
    } else {
      for (let i = index - 1; i >= 0; i--) {
        const h = heights.current[i] || 120;
        if (-dy > acc + h / 2) {
          acc += h;
          to = i;
        } else break;
      }
    }
    if (to !== index) onMove(index, to);
  };

  const pan = Gesture.Pan()
    .enabled(count > 1)
    .activateAfterLongPress(150)
    .onStart(() => {
      active.value = 1;
    })
    .onUpdate((e) => {
      ty.value = e.translationY;
    })
    .onEnd((e) => {
      scheduleOnRN(drop, e.translationY);
    })
    .onFinalize(() => {
      ty.value = 0;
      active.value = withTiming(0, { duration: 120 });
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: ty.value }, { scale: 1 + active.value * 0.02 }],
    zIndex: active.value > 0 ? 10 : 0,
    shadowOpacity: active.value * 0.2,
    elevation: active.value * 8,
  }));

  const handle = (
    <GestureDetector gesture={pan}>
      <View
        testID={handleTestID}
        style={styles.handle}
        accessibilityLabel="Hold and drag to reorder"
        hitSlop={8}
      >
        <Ionicons name="reorder-three" size={22} color={count > 1 ? colors.muted : colors.border} />
      </View>
    </GestureDetector>
  );

  return (
    <Animated.View
      style={[styles.wrap, style]}
      onLayout={(e) => {
        heights.current[index] = e.nativeEvent.layout.height;
      }}
    >
      {children(handle)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { shadowColor: "#000", shadowOffset: { width: 0, height: 6 }, shadowRadius: 12 },
  handle: { width: 40, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -8 },
});
