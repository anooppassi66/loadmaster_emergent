import { Dimensions, Platform, StatusBar, useWindowDimensions } from "react-native";
import { useSafeAreaInsets as useLibInsets } from "react-native-safe-area-context";

/**
 * App-wide safe-area insets with an Android floor.
 *
 * Android (Expo SDK 57) is always edge-to-edge and most screens/popups are
 * full-screen translucent Modals. Some devices (foldables like the Galaxy
 * Flip, Expo Go shells) report 0 insets there, so headers slid under the
 * camera cut-out and bottom buttons under the 3-button nav bar. When a
 * side reports 0 on Android we fall back to the real status-bar height
 * (top) and a 3-button nav-bar height (bottom). Correct non-zero values
 * are always used as-is; iOS / web are untouched.
 */
const ANDROID_NAV_FALLBACK = 48;

export function useSafeAreaInsets() {
  const i = useLibInsets();
  // Only when the app really draws to the screen edges (window == screen).
  // Letterboxed shells report 0 correctly — no floor there (avoids the
  // white-strip double padding); AppModal keeps modals inside the bars.
  const win = useWindowDimensions();
  const edge = Dimensions.get("screen").height - win.height < 2;
  if (Platform.OS !== "android" || !edge) return i;
  return {
    ...i,
    top: i.top > 0 ? i.top : StatusBar.currentHeight ?? 24,
    bottom: i.bottom > 0 ? i.bottom : ANDROID_NAV_FALLBACK,
  };
}
