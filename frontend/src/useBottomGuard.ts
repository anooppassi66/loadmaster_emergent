import { Dimensions, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Permanent bottom-navigation guard (client report, Oct 2026).
 *
 * Never guess the shell from Constants.appOwnership — Expo Go on some
 * devices letterboxes the app (the system nav bar sits OUTSIDE the app
 * view, so padding the reported inset DOUBLE-pads and shows a white
 * strip), while standalone APKs, development builds and Android-15
 * Expo Go draw edge-to-edge (the nav bar OVERLAPS the app view, so the
 * real inset MUST be padded or content hides behind the system
 * buttons).
 *
 * Detect it at runtime instead: Dimensions "window" is the app's
 * drawable area, "screen" is the full physical display. Equal heights
 * ⇒ the app is drawing edge-to-edge right now.
 */
export function useIsEdgeToEdge(): boolean {
  const win = useWindowDimensions();
  const scr = Dimensions.get("screen");
  return scr.height - win.height < 2;
}

/**
 * Bottom padding for a NON-modal bar pinned to the screen bottom
 * (BottomTabBar): the real nav-bar inset when edge-to-edge, otherwise
 * just the aesthetic minimum. Works identically in Expo Go, dev
 * builds and installed APKs, on gesture-nav and 3-button-nav phones.
 */
export function useBottomBarPad(min: number): number {
  const insets = useSafeAreaInsets();
  return (useIsEdgeToEdge() ? insets.bottom : 0) + min;
}
