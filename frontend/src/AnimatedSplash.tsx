import React, { useCallback, useEffect, useState } from "react";
import { Dimensions, Image, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";

const BG = require("../assets/images/splash-bg.jpg");
const LOGO = require("../assets/images/login-logo.png");
const DROP_FROM = -Dimensions.get("window").height * 0.6;

/** Launch intro (~1.7s): construction background shows at once, the LM
 *  logo drops in from the top with a ball-bounce, gives a soft scale
 *  pulse, then the whole layer fades out to reveal the app. */
export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const y = useSharedValue(DROP_FROM);
  const scale = useSharedValue(1);
  const logoOpacity = useSharedValue(0);
  const layer = useSharedValue(1);
  const bgOpacity = useSharedValue(0);
  // Background must be fully decoded before anything shows — it then
  // appears in one smooth fade (never a top-to-bottom paint), and only
  // after that does the logo start its drop.
  const [bgReady, setBgReady] = useState(false);
  const markReady = useCallback(() => setBgReady(true), []);
  useEffect(() => {
    const t = setTimeout(markReady, 1500); // safety: never hang on a missed onLoad
    return () => clearTimeout(t);
  }, [markReady]);

  useEffect(() => {
    if (!bgReady) return;
    bgOpacity.value = withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) });
    // Logo waits until the background fade has fully finished.
    logoOpacity.value = withDelay(320, withTiming(1, { duration: 150 }));
    y.value = withDelay(320, withTiming(0, { duration: 900, easing: Easing.bounce }));
    scale.value = withDelay(
      1220,
      withSequence(
        withTiming(1.08, { duration: 180, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: 180, easing: Easing.inOut(Easing.quad) }),
      ),
    );
    layer.value = withDelay(
      1620,
      withTiming(0, { duration: 300 }, (finished) => {
        if (finished) runOnJS(onDone)();
      }),
    );
  }, [bgReady, bgOpacity, y, scale, logoOpacity, layer, onDone]);

  const bgStyle = useAnimatedStyle(() => ({ opacity: bgOpacity.value }));

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logoOpacity.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));
  const layerStyle = useAnimatedStyle(() => ({ opacity: layer.value }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.root, layerStyle]} testID="animated-splash">
      <Animated.View style={[s.bg, bgStyle]}>
        <Image source={BG} style={s.bg} resizeMode="cover" fadeDuration={0} onLoad={markReady} onError={markReady} />
      </Animated.View>
      <View style={s.center} pointerEvents="none">
        <Animated.Image testID="splash-logo" source={LOGO} style={[s.logo, logoStyle]} resizeMode="contain" />
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  // Fixed light tone matching the background art in both themes.
  root: { zIndex: 9999, elevation: 9999, backgroundColor: "#EAF2FC" },
  // Sits a little above true centre so the logo clears the skyline art.
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: "18%" },
  logo: { width: 170, height: 170 },
  bg: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
});
