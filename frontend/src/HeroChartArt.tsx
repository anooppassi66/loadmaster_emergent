import Svg, { Circle, G, Path, Rect } from "react-native-svg";

/**
 * Hero finance art — faint growth-chart line-art for the navy Home hero:
 * dot grid (4%), small bar chart (5%), smooth rising line + end dot (8%).
 * Outline/white only, right side only, static. Purely decorative — not
 * tied to real numbers.
 */
export function HeroChartArt({ width = 200, height = 74 }: { width?: number; height?: number }) {
  const bars = [14, 20, 16, 28, 24, 36, 32, 44];
  return (
    <Svg width={width} height={height} viewBox="0 0 200 74" preserveAspectRatio="xMaxYMax meet">
      {/* Dot grid */}
      <G fill="#FFFFFF" fillOpacity={0.04}>
        {[0, 1, 2, 3].map((r) =>
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => <Circle key={`${r}-${c}`} cx={14 + c * 19} cy={8 + r * 18} r={1.2} />),
        )}
      </G>
      {/* Bars */}
      <G fill="#FFFFFF" fillOpacity={0.05}>
        {bars.map((h, i) => (
          <Rect key={i} x={30 + i * 20} y={72 - h} width={9} height={h} rx={2} />
        ))}
      </G>
      {/* Rising line + end dot */}
      <G stroke="#FFFFFF" strokeOpacity={0.08} strokeWidth={1.6} fill="none" strokeLinecap="round">
        <Path d="M20 58 C44 54 52 40 72 44 S104 52 120 34 S156 26 168 18 S184 10 190 8" />
      </G>
      <Circle cx={190} cy={8} r={3} fill="#FFFFFF" fillOpacity={0.1} />
      <Circle cx={190} cy={8} r={6} stroke="#FFFFFF" strokeOpacity={0.06} strokeWidth={1} fill="none" />
    </Svg>
  );
}
