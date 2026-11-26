import React from "react";
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { useFabPress } from "./fabMotion";

const APressable = Animated.createAnimatedComponent(Pressable);

/** Pressable for custom floating buttons — same press dip + haptic as
 *  the Notes FAB / PrimaryFab (fabMotion.ts). Style stays the caller's. */
export function FabPressable({ style, ...rest }: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle> }) {
  const press = useFabPress();
  return (
    <APressable
      {...rest}
      onPressIn={(e) => {
        press.onPressIn();
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        press.onPressOut();
        rest.onPressOut?.(e);
      }}
      accessibilityRole={rest.accessibilityRole ?? "button"}
      style={[style, { transform: [{ scale: press.scale }] }]}
    />
  );
}
