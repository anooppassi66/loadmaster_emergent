import type { ReactNode } from "react";
import { useLayoutEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors } from "./theme";

export type ReorderState = {
  /** Index being dragged, -1 when idle. */
  from: SharedValue<number>;
  /** Finger offset of the dragged row. */
  dy: SharedValue<number>;
  /** Measured height of every row (by index). */
  heights: SharedValue<number[]>;
};

/** Shared drag state for one list. Resets once the reordered list renders,
 *  so rows never jump between the drop animation and the new order. */
export function useReorder(list: unknown): ReorderState {
  const from = useSharedValue(-1);
  const dy = useSharedValue(0);
  const heights = useSharedValue<number[]>([]);
  useLayoutEffect(() => {
    from.value = -1;
    dy.value = 0;
  }, [list, from, dy]);
  return { from, dy, heights };
}

/** Slot the dragged row would land in for the current finger offset. */
function targetIndex(from: number, dy: number, h: number[], count: number) {
  "worklet";
  let to = from;
  let acc = 0;
  if (dy > 0) {
    for (let i = from + 1; i < count; i++) {
      const hi = h[i] || 120;
      if (dy > acc + hi / 2) {
        acc += hi;
        to = i;
      } else break;
    }
  } else {
    for (let i = from - 1; i >= 0; i--) {
      const hi = h[i] || 120;
      if (-dy > acc + hi / 2) {
        acc += hi;
        to = i;
      } else break;
    }
  }
  return to;
}

/** Distance from the dragged row's slot to slot `to`. */
function slotOffset(from: number, to: number, h: number[]) {
  "worklet";
  let off = 0;
  if (to > from) for (let i = from + 1; i <= to; i++) off += h[i] || 120;
  else for (let i = to; i < from; i++) off -= h[i] || 120;
  return off;
}

/**
 * One draggable row of a vertical list. Hold the ☰ handle and drag: the
 * other rows slide out of the way live, and on release the row settles into
 * its new slot. Only the handle starts a drag, so page scrolling is safe.
 */
export function ReorderItem({
  index,
  count,
  drag,
  onMove,
  handleTestID,
  children,
}: {
  index: number;
  count: number;
  drag: ReorderState;
  onMove: (from: number, to: number) => void;
  handleTestID: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { from, dy, heights } = drag;

  const finish = (to: number) => {
    if (to !== index) onMove(index, to);
    else {
      from.value = -1;
      dy.value = 0;
    }
  };

  const pan = Gesture.Pan()
    .enabled(count > 1)
    .activateAfterLongPress(150)
    .onStart(() => {
      dy.value = 0;
      from.value = index;
    })
    .onUpdate((e) => {
      dy.value = e.translationY;
    })
    .onEnd((e) => {
      const to = targetIndex(index, e.translationY, heights.value, count);
      dy.value = withTiming(slotOffset(index, to, heights.value), { duration: 140 }, () => {
        scheduleOnRN(finish, to);
      });
    })
    .onFinalize((_e, success) => {
      if (!success) {
        from.value = -1;
        dy.value = 0;
      }
    });

  const style = useAnimatedStyle(() => {
    const f = from.value;
    if (f === index) {
      return {
        transform: [{ translateY: dy.value }, { scale: 1.02 }],
        zIndex: 10,
        shadowOpacity: 0.2,
        elevation: 8,
      };
    }
    let shift = 0;
    if (f >= 0) {
      const h = heights.value;
      const to = targetIndex(f, dy.value, h, count);
      const hf = h[f] || 120;
      if (f < index && index <= to) shift = -hf;
      else if (to <= index && index < f) shift = hf;
    }
    return {
      transform: [{ translateY: f >= 0 ? withTiming(shift, { duration: 150 }) : 0 }, { scale: 1 }],
      zIndex: 0,
      shadowOpacity: 0,
      elevation: 0,
    };
  });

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
        const h = e.nativeEvent.layout.height;
        if (heights.value[index] !== h) {
          const next = [...heights.value];
          next[index] = h;
          heights.value = next;
        }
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
