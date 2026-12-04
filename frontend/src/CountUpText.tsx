import React, { useEffect, useRef, useState } from "react";
import { Text, type TextProps } from "react-native";

// Each amount counts up only once per app launch; afterwards (tab
// switches, refreshes, new data) it simply shows the new value.
const counted = new Set<string>();
const DURATION = 1200;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

type Props = Omit<TextProps, "children"> & {
  value: number;
  format: (n: number) => string;
  /** Unique per amount, e.g. "home-to-collect". */
  countKey: string;
};

/** Amount text that counts up from 0 to `value` (~1.2s, ease-out) the
 *  first time it mounts. Mount it only once the data has loaded. */
export function CountUpText({ value, format, countKey, ...rest }: Props) {
  const target = useRef(value);
  target.current = value;
  const [shown, setShown] = useState(() => (counted.has(countKey) ? value : 0));
  const [running, setRunning] = useState(false);
  // Start on the first real (non-zero) value — the hero can mount just
  // before the sync returns, and counting over a ₹0 placeholder would
  // make the number sit at 0 and then jump.
  const waiting = !running && !counted.has(countKey);
  useEffect(() => {
    if (waiting && value > 0) setRunning(true);
  }, [waiting, value]);

  useEffect(() => {
    if (!running) return;
    counted.add(countKey);
    let raf = 0;
    let start = 0;
    const tick = () => {
      // Clock starts on the first painted frame, so a heavy render at
      // mount can't make the opening steps skip ahead.
      if (!start) start = Date.now();
      const t = Math.min(1, (Date.now() - start) / DURATION);
      // Reads the latest target every frame, so a fresh value arriving
      // mid-count is reached smoothly instead of jumping afterwards.
      setShown(target.current * easeOut(t));
      if (t < 1) raf = requestAnimationFrame(tick);
      else setRunning(false);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, countKey]);

  return <Text {...rest}>{format(running ? shown : waiting && value > 0 ? 0 : value)}</Text>;
}
