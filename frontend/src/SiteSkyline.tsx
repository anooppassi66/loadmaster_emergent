import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, G, Line, Path, Rect } from "react-native-svg";
import { colors } from "./theme";

/**
 * Decorative "site skyline" footer — buildings, a faint crane, a road
 * and slow-moving tippers. Purely visual: very low opacity, never
 * touchable, sits behind/after content. `animated={false}` (lists) or
 * the OS "Reduce motion" setting keeps the trucks parked.
 */
export function SiteSkyline({
  height = 140,
  animated = true,
  style,
  testID = "site-skyline",
}: {
  height?: number;
  animated?: boolean;
  style?: any;
  testID?: string;
}) {
  const { width } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);
  const move = animated && !reduceMotion;
  const roadY = height - 26; // road band top, in px

  return (
    <View pointerEvents="none" style={[{ height, width: "100%", overflow: "hidden" }, style]} testID={testID}>
      <Svg width="100%" height={height} viewBox={`0 0 400 ${height}`} preserveAspectRatio="xMidYMax slice">
        {/* Crane — the faintest layer */}
        <G opacity={0.04} stroke={colors.brand} strokeWidth={1.4} fill="none">
          <Line x1={262} y1={roadY} x2={262} y2={roadY - 92} />
          <Line x1={256} y1={roadY} x2={256} y2={roadY - 92} />
          <Path d={`M256 ${roadY - 10} L262 ${roadY - 22} L256 ${roadY - 34} L262 ${roadY - 46} L256 ${roadY - 58} L262 ${roadY - 70} L256 ${roadY - 82}`} />
          <Line x1={226} y1={roadY - 92} x2={350} y2={roadY - 92} />
          <Line x1={259} y1={roadY - 104} x2={226} y2={roadY - 92} />
          <Line x1={259} y1={roadY - 104} x2={350} y2={roadY - 92} />
          <Line x1={330} y1={roadY - 92} x2={330} y2={roadY - 66} />
          <Rect x={324} y={roadY - 66} width={12} height={8} />
        </G>
        {/* Buildings — small + large mix */}
        <G opacity={0.05} fill={colors.brand}>
          <Rect x={8} y={roadY - 34} width={30} height={34} rx={2} />
          <Rect x={42} y={roadY - 70} width={36} height={70} rx={2} />
          <Rect x={82} y={roadY - 46} width={26} height={46} rx={2} />
          <Rect x={112} y={roadY - 96} width={40} height={96} rx={2} />
          <Rect x={156} y={roadY - 28} width={30} height={28} rx={2} />
          <Rect x={190} y={roadY - 60} width={32} height={60} rx={2} />
          <Rect x={282} y={roadY - 40} width={28} height={40} rx={2} />
          <Rect x={314} y={roadY - 78} width={38} height={78} rx={2} />
          <Rect x={356} y={roadY - 50} width={36} height={50} rx={2} />
        </G>
        {/* Windows — slightly stronger dots on the tall blocks */}
        <G opacity={0.05} fill={colors.surface}>
          {[0, 1, 2, 3, 4, 5].map((r) => (
            <G key={r}>
              <Rect x={120} y={roadY - 88 + r * 14} width={6} height={6} />
              <Rect x={136} y={roadY - 88 + r * 14} width={6} height={6} />
            </G>
          ))}
        </G>
        {/* Road */}
        <Rect x={0} y={roadY} width={400} height={14} fill={colors.brand} opacity={0.05} />
        <Line x1={0} y1={roadY + 7} x2={400} y2={roadY + 7} stroke={colors.brand} strokeWidth={1} strokeDasharray="10 8" opacity={0.08} />
      </Svg>
      {/* Tippers on the road */}
      <Truck move={move} width={width} y={roadY - 15} duration={18000} delay={0} />
      <Truck move={move} width={width} y={roadY - 12} duration={24000} delay={6000} reverse small />
    </View>
  );
}

function Truck({
  move,
  width,
  y,
  duration,
  delay,
  reverse,
  small,
}: {
  move: boolean;
  width: number;
  y: number;
  duration: number;
  delay: number;
  reverse?: boolean;
  small?: boolean;
}) {
  const t = useRef(new Animated.Value(reverse ? 0.7 : 0.2)).current;
  useEffect(() => {
    if (!move) return;
    t.setValue(0);
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 1, duration, easing: Easing.linear, delay, useNativeDriver: Platform.OS !== "web" }),
    );
    loop.start();
    return () => loop.stop();
  }, [move, duration, delay, t]);
  const w = small ? 40 : 48;
  const from = reverse ? width + w : -w;
  const to = reverse ? -w : width + w;
  return (
    <Animated.View
      style={[
        styles.truck,
        {
          top: y,
          width: w,
          opacity: 0.1,
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) },
            { scaleX: reverse ? -1 : 1 },
          ],
        },
      ]}
    >
      <Svg width={w} height={w * 0.42} viewBox="0 0 48 20">
        {/* Tipper bed */}
        <Path d="M2 3 L28 3 L26 13 L4 13 Z" fill={colors.brand} />
        {/* Cab */}
        <Path d="M29 6 L39 6 L45 11 L45 15 L29 15 Z" fill={colors.brand} />
        <Rect x={4} y={13} width={41} height={2.5} fill={colors.brand} />
        <Circle cx={10} cy={17} r={2.6} fill={colors.brand} />
        <Circle cx={20} cy={17} r={2.6} fill={colors.brand} />
        <Circle cx={39} cy={17} r={2.6} fill={colors.brand} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  truck: { position: "absolute", left: 0 },
});
