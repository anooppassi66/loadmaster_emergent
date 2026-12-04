import React from "react";
import { Image, StyleSheet, View } from "react-native";

/** Shown while the app restores the session — continues the native
 *  splash exactly (same white background, same LM logo, same size) so
 *  the hand-off from launch screen to app is seamless. No spinner. */
export function BootLoader() {
  return (
    <View style={s.root} testID="boot-loader">
      <Image source={require("../assets/images/splash-bg.jpg")} style={s.bg} resizeMode="cover" fadeDuration={0} />
      <Image
        testID="boot-logo"
        source={require("../assets/images/login-logo.png")}
        style={s.logo}
        resizeMode="contain"
        fadeDuration={0}
      />
    </View>
  );
}

const s = StyleSheet.create({
  // Fixed white in both themes: must match the native splash backgroundColor.
  // Same background art + resting logo position as AnimatedSplash, so a
  // slow session restore after the intro looks continuous.
  root: { flex: 1, backgroundColor: "#EAF2FC", alignItems: "center", justifyContent: "center", paddingBottom: "18%" },
  logo: { width: 170, height: 170 },
  bg: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
});
