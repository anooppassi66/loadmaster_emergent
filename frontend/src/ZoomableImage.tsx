import React, { useEffect } from "react";
import { Image, StyleSheet } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * Pinch-to-zoom image (client request, Jun 2026): two-finger pinch zooms
 * up to 5×, one-finger drag pans while zoomed, double-tap toggles 1× ↔
 * 2.5×. Panning is clamped so the photo never slides off-screen.
 */
const MAX = 5;

export function ZoomableImage({
  uri,
  width,
  height,
  rotation = 0,
  onSwipe,
  testID,
}: {
  /** Called with -1 / +1 on a horizontal swipe while NOT zoomed. */
  onSwipe?: (dir: number) => void;
  uri: string;
  width: number;
  height: number;
  /** 0 / 90 / 180 / 270 — width/height are the ROTATED (on-screen) box. */
  rotation?: number;
  testID?: string;
}) {
  const sideways = rotation % 180 !== 0;
  const imgW = sideways ? height : width;
  const imgH = sideways ? width : height;
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  // Reset whenever a different photo or rotation is shown.
  useEffect(() => {
    scale.value = 1;
    savedScale.value = 1;
    tx.value = 0;
    ty.value = 0;
    savedTx.value = 0;
    savedTy.value = 0;
  }, [uri, rotation, scale, savedScale, tx, ty, savedTx, savedTy]);

  const clamp = (v: number, s: number, size: number) => {
    "worklet";
    const max = ((s - 1) * size) / 2;
    return Math.min(max, Math.max(-max, v));
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      const next = Math.min(MAX, Math.max(1, savedScale.value * e.scale));
      scale.value = next;
      tx.value = clamp(tx.value, next, width);
      ty.value = clamp(ty.value, next, height);
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onUpdate((e) => {
      if (scale.value <= 1) return;
      tx.value = clamp(savedTx.value + e.translationX, scale.value, width);
      ty.value = clamp(savedTy.value + e.translationY, scale.value, height);
    })
    .onEnd((e) => {
      savedTx.value = tx.value;
      savedTy.value = ty.value;
      if (
        onSwipe &&
        scale.value <= 1.01 &&
        Math.abs(e.translationX) > 50 &&
        Math.abs(e.translationX) > Math.abs(e.translationY)
      ) {
        scheduleOnRN(onSwipe, e.translationX < 0 ? 1 : -1);
      }
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const zoomIn = scale.value <= 1.01;
      const target = zoomIn ? 2.5 : 1;
      scale.value = withTiming(target);
      savedScale.value = target;
      tx.value = withTiming(0);
      ty.value = withTiming(0);
      savedTx.value = 0;
      savedTy.value = 0;
    });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <Animated.View style={[styles.box, { width, height }, style]} testID={testID}>
        <Image
          source={{ uri }}
          style={[
            styles.img,
            { width: imgW, height: imgH, transform: [{ rotate: `${rotation}deg` }] },
          ]}
          resizeMode="contain"
        />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center" },
  img: { borderRadius: 12 },
});
