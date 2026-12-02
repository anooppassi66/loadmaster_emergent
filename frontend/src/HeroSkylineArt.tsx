import Svg, { G, Line, Path, Rect } from "react-native-svg";

/**
 * Hero line-art — faint white outline skyline (buildings + crane) for
 * the navy Home hero. Outline only, ~7% opacity, right side only so the
 * amounts on the left stay clean. Static (no animation).
 */
export function HeroSkylineArt({ width = 210, height = 96 }: { width?: number; height?: number }) {
  const b = 95; // baseline in the 220×96 viewBox
  return (
    <Svg width={width} height={height} viewBox="0 0 220 96" preserveAspectRatio="xMaxYMax meet">
      {/* Crane — faintest */}
      <G stroke="#FFFFFF" strokeOpacity={0.05} strokeWidth={1} fill="none">
        <Line x1={150} y1={b} x2={150} y2={6} />
        <Line x1={156} y1={b} x2={156} y2={6} />
        <Path d={`M150 86 L156 74 L150 62 L156 50 L150 38 L156 26 L150 14`} />
        <Line x1={104} y1={6} x2={204} y2={6} />
        <Line x1={153} y1={-4} x2={106} y2={6} />
        <Line x1={153} y1={-4} x2={204} y2={6} />
        <Line x1={120} y1={6} x2={120} y2={26} />
        <Rect x={115} y={26} width={10} height={6} />
      </G>
      {/* Buildings — outline, small + large mix */}
      <G stroke="#FFFFFF" strokeOpacity={0.075} strokeWidth={1} fill="none">
        <Rect x={6} y={b - 34} width={26} height={34} />
        <Rect x={38} y={b - 62} width={30} height={62} />
        <Rect x={74} y={b - 44} width={24} height={44} />
        <Rect x={166} y={b - 74} width={30} height={74} />
        <Rect x={200} y={b - 40} width={18} height={40} />
        {/* Window rows */}
        <Path d={`M44 ${b - 52} H62 M44 ${b - 40} H62 M44 ${b - 28} H62 M44 ${b - 16} H62`} />
        <Path d={`M172 ${b - 62} H190 M172 ${b - 50} H190 M172 ${b - 38} H190 M172 ${b - 26} H190 M172 ${b - 14} H190`} />
        <Path d={`M80 ${b - 32} H92 M80 ${b - 20} H92`} />
        {/* Under-construction frame */}
        <Path d={`M104 ${b} V${b - 30} M120 ${b} V${b - 30} M136 ${b} V${b - 30} M100 ${b - 15} H140 M100 ${b - 30} H140`} />
        <Line x1={0} y1={b} x2={220} y2={b} />
      </G>
    </Svg>
  );
}
