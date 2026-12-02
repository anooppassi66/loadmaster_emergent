import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";

/**
 * Decorative construction-site footer (reference: pastel city skyline,
 * site under construction, crane, trees and a road with tippers).
 * The ROAD is the very bottom edge so the scene sits flush on the tab
 * bar. Purely visual — never touchable. `animated={false}` or the OS
 * "Reduce motion" setting parks the vehicles.
 *
 * Fixed illustration palette (same in every theme — it's artwork).
 */
const P = {
  skyTop: "#FFFFFF",
  skyBot: "#EEF4FB",
  far: "#E3ECF7",
  mid: "#D3E2F4",
  midWin: "#F4F8FD",
  near: "#C3D7EF",
  frame: "#D5DBE3",
  crane: "#F6C945",
  tree: "#A7D98B",
  treeDark: "#8CCB6E",
  trunk: "#B9A58C",
  sand: "#EBDDBF",
  gravel: "#B7BEC8",
  curb: "#E6EAF0",
  road: "#D9DEE6",
  dash: "#FFFFFF",
  tipper: "#F6C945",
  cab: "#FFFFFF",
  wheel: "#6B7280",
};

export function SiteSkyline({
  height = 160,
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
  const H = height;
  const roadTop = H - 30; // road = bottom 30px, flush with the tab bar
  const g = roadTop - 4; // ground line (curb top)

  return (
    <View pointerEvents="none" style={[{ height: H, width: "100%", overflow: "hidden" }, style]} testID={testID}>
      <Svg width="100%" height={H} viewBox={`0 0 400 ${H}`} preserveAspectRatio="xMidYMax slice">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={P.skyTop} stopOpacity="0" />
            <Stop offset="1" stopColor={P.skyBot} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={400} height={H} fill="url(#sky)" />

        {/* Far skyline + faint distant crane */}
        <G fill={P.far}>
          <Rect x={0} y={g - 52} width={22} height={52} />
          <Rect x={26} y={g - 70} width={18} height={70} />
          <Rect x={92} y={g - 58} width={24} height={58} />
          <Rect x={150} y={g - 64} width={20} height={64} />
          <Rect x={206} y={g - 74} width={16} height={74} />
          <Rect x={300} y={g - 60} width={22} height={60} />
          <Rect x={372} y={g - 66} width={28} height={66} />
        </G>
        <G stroke={P.far} strokeWidth={1.4} fill="none">
          <Line x1={78} y1={g} x2={78} y2={g - 78} />
          <Line x1={64} y1={g - 78} x2={112} y2={g - 74} />
        </G>

        {/* Mid buildings with windows */}
        <G>
          <Rect x={12} y={g - 64} width={30} height={64} fill={P.mid} />
          <Rect x={48} y={g - 40} width={26} height={40} fill={P.mid} />
          <Rect x={118} y={g - 46} width={30} height={46} fill={P.mid} />
          <Rect x={176} y={g - 34} width={22} height={34} fill={P.mid} />
          <Rect x={328} y={g - 72} width={30} height={72} fill={P.near} />
          <Rect x={362} y={g - 44} width={30} height={44} fill={P.mid} />
          <G fill={P.midWin}>
            {[0, 1, 2, 3, 4].map((r) => (
              <G key={r}>
                <Rect x={17} y={g - 58 + r * 11} width={7} height={5} />
                <Rect x={30} y={g - 58 + r * 11} width={7} height={5} />
                <Rect x={334} y={g - 64 + r * 12} width={6} height={7} />
                <Rect x={346} y={g - 64 + r * 12} width={6} height={7} />
              </G>
            ))}
            {[0, 1, 2].map((r) => (
              <G key={`m${r}`}>
                <Rect x={123} y={g - 40 + r * 12} width={6} height={5} />
                <Rect x={136} y={g - 40 + r * 12} width={6} height={5} />
                <Rect x={367} y={g - 38 + r * 12} width={6} height={5} />
                <Rect x={380} y={g - 38 + r * 12} width={6} height={5} />
              </G>
            ))}
          </G>
        </G>

        {/* Site under construction + crane + heaps */}
        <G stroke={P.frame} strokeWidth={2.2} fill="none">
          <Path d={`M232 ${g} V${g - 44} M252 ${g} V${g - 44} M272 ${g} V${g - 44} M292 ${g} V${g - 44}`} />
          <Path d={`M228 ${g - 15} H296 M228 ${g - 30} H296 M228 ${g - 44} H296`} />
          <Path d={`M272 ${g - 44} V${g - 54} M292 ${g - 44} V${g - 54} M272 ${g - 54} H296`} />
        </G>
        <G stroke={P.crane} strokeWidth={1.6} fill="none" opacity={0.85}>
          <Line x1={306} y1={g} x2={306} y2={g - 96} />
          <Line x1={312} y1={g} x2={312} y2={g - 96} />
          <Path d={`M306 ${g - 8} L312 ${g - 20} L306 ${g - 32} L312 ${g - 44} L306 ${g - 56} L312 ${g - 68} L306 ${g - 80} L312 ${g - 92}`} />
          <Line x1={250} y1={g - 96} x2={334} y2={g - 96} />
          <Line x1={309} y1={g - 108} x2={252} y2={g - 96} />
          <Line x1={309} y1={g - 108} x2={334} y2={g - 96} />
          <Line x1={268} y1={g - 96} x2={268} y2={g - 76} />
        </G>
        <Rect x={262} y={g - 76} width={12} height={5} fill={P.gravel} opacity={0.8} />
        <Rect x={326} y={g - 100} width={9} height={7} fill={P.crane} opacity={0.85} />
        <Path d={`M196 ${g} Q212 ${g - 14} 228 ${g} Z`} fill={P.sand} />
        <Path d={`M296 ${g} Q312 ${g - 16} 330 ${g} Z`} fill={P.gravel} opacity={0.7} />

        {/* Trees along the curb */}
        {[6, 62, 108, 162, 210, 356, 390].map((x, i) => {
          const r = i % 2 ? 7 : 9;
          return (
            <G key={x}>
              <Rect x={x - 1} y={g - r - 2} width={2} height={r + 2} fill={P.trunk} />
              <Circle cx={x} cy={g - r - 4} r={r} fill={i % 3 ? P.tree : P.treeDark} />
            </G>
          );
        })}

        {/* Curb + road (bottom edge) */}
        <Rect x={0} y={g} width={400} height={4} fill={P.curb} />
        <Rect x={0} y={roadTop} width={400} height={30} fill={P.road} />
        <Line x1={0} y1={roadTop + 16} x2={400} y2={roadTop + 16} stroke={P.dash} strokeWidth={1.6} strokeDasharray="12 10" />
      </Svg>
      {/* Vehicles: tipper left→right (near lane), tipper right→left (far lane) */}
      <Vehicle move={move} width={width} top={roadTop + 2} duration={22000} delay={0} start={0.15} kind="tipper" />
      <Vehicle move={move} width={width} top={roadTop - 9} duration={30000} delay={0} start={0.6} kind="tipper" reverse small />
    </View>
  );
}

function Vehicle({
  move,
  width,
  top,
  duration,
  delay,
  start,
  reverse,
  small,
}: {
  move: boolean;
  width: number;
  top: number;
  duration: number;
  delay: number;
  start: number;
  kind: "tipper";
  reverse?: boolean;
  small?: boolean;
}) {
  const t = useRef(new Animated.Value(start)).current;
  useEffect(() => {
    if (!move) return;
    // First pass continues from the parked spot, then loops edge→edge
    // at one constant speed — linear easing, native driver (no jank).
    const rest = Animated.timing(t, {
      toValue: 1,
      duration: duration * (1 - start),
      easing: Easing.linear,
      delay,
      useNativeDriver: Platform.OS !== "web",
    });
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: Platform.OS !== "web" }),
      { resetBeforeIteration: true },
    );
    let stopped = false;
    rest.start(({ finished }) => {
      if (!finished || stopped) return;
      t.setValue(0);
      loop.start();
    });
    return () => {
      stopped = true;
      rest.stop();
      loop.stop();
    };
  }, [move, duration, delay, start, t]);
  const w = small ? 44 : 58;
  const from = reverse ? width + w : -w;
  const to = reverse ? -w : width + w;
  return (
    <Animated.View
      style={[
        styles.vehicle,
        {
          top,
          width: w,
          opacity: small ? 0.75 : 0.95,
          transform: [
            { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) },
            { scaleX: reverse ? -1 : 1 },
          ],
        },
      ]}
    >
      <Svg width={w} height={w * 0.44} viewBox="0 0 50 22">
        {/* Gravel heap + yellow tipper bed */}
        <Path d="M5 5 Q16 -1 28 5 Z" fill={P.gravel} />
        <Path d="M2 5 L30 5 L28 15 L4 15 Z" fill={P.tipper} />
        {/* White cab with window */}
        <Path d="M31 6 L41 6 L47 12 L47 17 L31 17 Z" fill={P.cab} stroke="#D1D5DB" strokeWidth={0.6} />
        <Path d="M38 8 L41 8 L45 12 L38 12 Z" fill="#BFD3EA" />
        <Rect x={3} y={15} width={44} height={2.5} fill="#9CA3AF" />
        <Circle cx={10} cy={19} r={2.8} fill={P.wheel} />
        <Circle cx={18} cy={19} r={2.8} fill={P.wheel} />
        <Circle cx={41} cy={19} r={2.8} fill={P.wheel} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  vehicle: { position: "absolute", left: 0 },
});
